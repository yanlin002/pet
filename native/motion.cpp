#include "motion.hpp"

namespace pet {
void Spring::advance(double goal, double stiffness, double damping, double dt) {
    velocity += ((goal - value) * stiffness - velocity * damping) * dt;
    value += velocity * dt;
}

Animal::Animal(Vec head) {
    body[0] = head;
    for (int i = 1; i < count; ++i)
        body[i] = body[i - 1] - axis(0.32 * std::sin(i * 0.39)) * spacing;
    previous = body;
    stepFeet(0, true);
}

double Animal::orientation(int i) const {
    return (body[std::max(0, i - 1)] - body[std::min(count - 1, i + 1)]).angle();
}

Vec Animal::center() const {
    Vec lo = body[0], hi = lo;
    for (Vec p : body) {
        lo = {std::min(lo.x, p.x), std::min(lo.y, p.y)};
        hi = {std::max(hi.x, p.x), std::max(hi.y, p.y)};
    }
    return (lo + hi) * 0.5;
}

void Animal::tick(Vec target) {
    time += dt;
    const Vec before = body[0];
    if (grip >= 0)
        hang(target);
    else
        walk(target);
    posture(target);
    stepFeet((body[0] - before).length(), grip >= 0);
}

void Animal::posture(Vec target) {
    const Vec offset = target - body[0];
    const double direction = offset.length() < 1 ? 0 : wrap(offset.angle() - orientation(0));
    const double focus = std::min(1.0, speed.value / 280);
    gaze.advance(limit(direction, 1.1), 425, 35, dt);
    neck.advance(limit(direction * 0.54, 0.55), 112, 19, dt);
    for (int i = 0; i < 2; ++i) {
        const int side = 2 * i - 1;
        const double scan = (0.19 - 0.09 * focus) * std::sin(time * (4.7 + i * 0.6) + i);
        feelers[i].advance(side * (0.57 + scan) + 0.29 * gaze.value, 226, 21, dt);
    }
}

void Animal::walk(Vec target) {
    const Vec offset = target - body[0];
    const double distance = offset.length();
    const double gap = std::max(0.0, distance - stop);
    const double turn = wrap(offset.angle() - heading);
    // Damped angular velocity lets the head commit to a U-turn instead of
    // flipping between +/- pi when the cursor crosses directly behind it.
    const double steering =
        std::abs(turn) > 2.85 && std::abs(yawRate) > 0.3 ? std::copysign(std::abs(turn), yawRate) : turn;
    yawRate += (46 * steering - 13 * yawRate) * dt;
    yawRate = limit(yawRate, 4.1);
    if (gap > 0.4)
        heading = wrap(heading + yawRate * dt);
    else
        yawRate = 0;

    const double cruise = 335 - 125 * std::min(1.0, std::abs(turn));
    speed.advance(gap <= 0.4 ? 0 : std::min(cruise, gap * 4.1), 205, 29, dt);
    const double stride = gap <= 0.4 ? 0 : std::min(gap, std::max(0.0, speed.value) * dt);
    const double sway = 0.105 * std::sin(travel * 2 * pi / 135) * std::min(1.0, gap / 85);
    travel += stride;

    // Predict with damped momentum, then project each link onto a fixed
    // radius and a cone around the preceding link. The head stays pinned.
    const auto old = body;
    body[0] = body[0] + axis(heading + sway) * stride;
    double angle = 0;
    for (int i = 1; i < count; ++i) {
        const double tail = double(i) / (count - 1);
        const Vec predicted = old[i] + (old[i] - previous[i]) * (0.26 + 0.43 * tail);
        const double desired = (body[i - 1] - predicted).angle();
        angle = i == 1 ? desired : angle + limit(wrap(desired - angle), bend);
        body[i] = body[i - 1] - axis(angle) * spacing;
    }
    previous = old;
}

void Animal::grab(Vec point) {
    grip = 0;
    for (int i = 1; i < count; ++i)
        if ((body[i] - point).length() < (body[grip] - point).length())
            grip = i;
    gripOffset = body[grip] - point;
    gripAngle = orientation(grip);
    previous = body;
    speed = {};
    yawRate = 0;
}

void Animal::hang(Vec point) {
    const auto old = body;
    body[grip] = point + gripOffset;
    for (int direction : {-1, 1}) {
        double angle = gripAngle + (direction > 0 ? pi : 0);
        for (int i = grip + direction; i >= 0 && i < count; i += direction) {
            const Vec predicted = old[i] + (old[i] - previous[i]) * 0.975 + Vec{0, 1250 * dt * dt};
            const Vec parent = body[i - direction];
            const double next = (predicted - parent).angle();
            const double cone = i == grip + direction ? bend * 0.5 : bend;
            angle += limit(wrap(next - angle), cone);
            body[i] = parent + axis(angle) * spacing;
        }
    }
    previous = old;
}

void Animal::release() {
    grip = -1;
    previous = body;
    heading = orientation(0);
}

// Parallel upper and distal links form half the total reach. Solving the
// triangle directly keeps both bends on their anatomical side at full reach.
static void solve(Foot& foot, int side) {
    const Vec span = foot.toe - foot.root;
    const double h = std::sqrt(std::max(0.0, Animal::leg * Animal::leg - span.length() * span.length()));
    const Vec outward = span + span.unit().normal() * (side * h);
    foot.knee = foot.root + outward * 0.30;
    foot.ankle = foot.toe - outward * 0.20;
}

static Vec reachable(const Foot& foot, Vec point) {
    const Vec span = point - foot.root;
    const double maxReach = Animal::leg * 0.87;
    return span.length() > maxReach ? foot.root + span.unit() * maxReach : point;
}

void Animal::stepFeet(double distance, bool reset) {
    constexpr double cycle = 39;
    for (int pair = 0; pair < pairs; ++pair) {
        const int i = pair + 2;
        const Vec forward = axis(orientation(i));
        const Vec normal = forward.normal();
        const double curve = limit(wrap(orientation(i - 1) - orientation(i + 1)) * 2, 1);
        auto& legs = feet[pair];
        std::array<Vec, 2> motion;
        int lift = -1;
        double priority = 0;
        for (int j = 0; j < 2; ++j) {
            auto& foot = legs[j];
            const int side = j * 2 - 1;
            const double tuck = std::max(0.0, curve * side);
            foot.root = body[i] + normal * (side * 7.0);
            const Vec anchor =
                foot.root + normal * (side * (28 - 9 * tuck)) - forward * (1 + 5.0 * pair / pairs);
            motion[j] = anchor - foot.anchor;
            foot.anchor = anchor;
            if (reset) {
                foot.toe = anchor;
                foot.swinging = false;
                foot.progress = 0;
                continue;
            }
            if (foot.swinging)
                continue;
            const double extension = (foot.toe - foot.root).length() / leg;
            const double error = (foot.toe - anchor).length();
            const double phase = travel / cycle + pair * 0.125 + j * 0.5;
            const bool due = std::floor(phase) != std::floor(phase - distance / cycle);
            if (extension > 0.92 && extension > priority) {
                lift = j;
                priority = extension;
            } else if (!legs[1 - j].swinging && priority == 0 && ((due && error > 2) || error > 22)) {
                lift = j;
            }
        }
        if (lift >= 0) {
            auto& support = legs[1 - lift];
            if (support.swinging) {
                support.toe = reachable(support, support.toe);
                support.swinging = false;
                support.progress = 0;
            }
            auto& moving = legs[lift];
            moving.start = moving.toe;
            moving.swinging = true;
        }
        // World-space stance. Swing time adapts to the faster outer foot.
        const double advance = std::clamp(
            std::max({distance, motion[0].length(), motion[1].length()}) / (cycle * 0.40), dt / 0.16, 0.45);
        for (int j = 0; j < 2; ++j) {
            auto& foot = legs[j];
            if (foot.swinging) {
                const double t = std::min(1.0, foot.progress + advance);
                const double eased = t * t * (3 - 2 * t);
                const Vec lead = motion[j] * (0.65 / advance);
                const Vec swing = foot.start * (1 - eased) + (foot.anchor + lead) * eased;
                foot.toe = reachable(foot, swing - normal * ((j * 2 - 1) * 5.5 * std::sin(t * pi)));
                foot.progress = t;
                if (t >= 1) {
                    foot.swinging = false;
                    foot.progress = 0;
                }
            }
            solve(foot, j * 2 - 1);
        }
    }
}

bool Animal::resting() const {
    if (grip >= 0 || speed.value > 0.5 || std::abs(neck.velocity) > 0.04 || std::abs(gaze.velocity) > 0.04)
        return false;
    for (const auto& pair : feet)
        if (pair[0].swinging || pair[1].swinging)
            return false;
    return true;
}
} // namespace pet
