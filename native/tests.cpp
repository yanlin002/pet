#include "paint.hpp"
#include <cstdlib>
#include <iostream>

using namespace pet;

static void check(bool condition, const char* what) {
    if (!condition) {
        std::cerr << "Failed: " << what << '\n';
        std::exit(1);
    }
}

struct BoundsCheck {
    Vec center;
    void dot(Vec p, double radius, Ink) {
        Vec delta = p - center;
        check(std::max(std::abs(delta.x), std::abs(delta.y)) + radius <= 608 / 2 - 19, "clipped overlay");
    }
    void line(Vec a, Vec b, double width, Ink ink) {
        dot(a, width / 2, ink);
        dot(b, width / 2, ink);
    }
};

static void inspect(const Animal& pet, const Animal& before) {
    BoundsCheck bounds{pet.center()};
    paint(bounds, pet);
    for (int i = 1; i < Animal::count; ++i) {
        const Vec link = pet.body[i - 1] - pet.body[i];
        check(std::abs(link.length() - pet.spacing) < 1e-6, "spine length");
        if (i > 1)
            check(std::abs(wrap(link.angle() - (pet.body[i - 2] - pet.body[i - 1]).angle())) <=
                      pet.bend + 1e-6,
                  "bend");
    }
    for (int i = 0; i < pet.pairs; ++i) {
        check(!pet.feet[i][0].swinging || !pet.feet[i][1].swinging, "ground support");
        for (int j = 0; j < 2; ++j) {
            auto& foot = pet.feet[i][j];
            auto& old = before.feet[i][j];
            const double reach = (foot.root - foot.knee).length() + (foot.knee - foot.ankle).length() +
                                 (foot.ankle - foot.toe).length();
            check(std::abs(reach - pet.leg) < 1e-6, "leg length");
            if (pet.grip < 0 && !foot.swinging && !old.swinging)
                check((foot.toe - old.toe).length() < 1e-6, "foot sliding");
        }
    }
}

int main() {
    Animal pet({500, 350});
    std::array<int, 2> swings{};
    for (Vec target : {Vec{950, 350}, Vec{100, 350}, Vec{155, 600}, Vec{-150, 40}, Vec{920, 180}}) {
        for (int step = 0; step < 900; ++step) {
            const auto before = pet;
            pet.tick(target);
            inspect(pet, before);
            for (int j = 0; j < 2; ++j)
                swings[j] += pet.feet[10][j].swinging;
        }
        check(pet.resting(), "settles");
        check(std::abs((pet.body[0] - target).length() - pet.stop) < 0.6, "cursor clearance");
    }
    check(swings[0] > 0 && swings[1] > 0, "alternating gait");
    const Vec start = pet.body[0];
    for (int i = 0; i < 12; ++i)
        pet.tick(start + Vec{0, 20});
    check((pet.body[0] - start).length() < 1e-6 && std::abs(pet.gaze.value) > std::abs(pet.neck.value),
          "gaze leads neck at rest");

    const Vec anchor = pet.body[15];
    pet.grab(anchor);
    for (int i = 0; i < 300; ++i) {
        const auto before = pet;
        const Vec destination = anchor + Vec{100 * std::sin(i * 0.04), -i * 0.6};
        pet.tick(destination);
        check((pet.body[15] - destination).length() < 1e-6, "grab pin");
        inspect(pet, before);
    }
    pet.release();
    for (int i = 0; i < 3600; ++i) {
        const auto before = pet;
        pet.tick({500 + 380 * std::sin(i * 0.023), 350 + 210 * std::sin(i * 0.049)});
        inspect(pet, before);
    }
    std::cout << "Passed: gait, support, constraints, reversals, stopping, gaze, drag, release, pursuit\n";
}
