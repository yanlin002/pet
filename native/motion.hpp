#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>

namespace pet {
constexpr double pi = std::numbers::pi;
struct Vec {
    double x{}, y{};
    Vec operator+(Vec b) const { return {x + b.x, y + b.y}; }
    Vec operator-(Vec b) const { return {x - b.x, y - b.y}; }
    Vec operator*(double k) const { return {x * k, y * k}; }
    Vec normal() const { return {-y, x}; }
    double angle() const { return std::atan2(y, x); }
    double length() const { return std::sqrt(x * x + y * y); }
    Vec unit() const { return *this * (1 / std::max(length(), 1e-9)); }
};
inline Vec axis(double angle) { return {std::cos(angle), std::sin(angle)}; }
inline double wrap(double angle) { return std::remainder(angle, 2 * pi); }
inline double limit(double value, double bound) { return std::clamp(value, -bound, bound); }

struct Spring {
    double value{}, velocity{};
    void advance(double goal, double stiffness, double damping, double dt);
};

struct Foot {
    Vec root, knee, ankle, toe;
    Vec anchor, start;
    double progress{};
    bool swinging{};
};

struct Animal {
    static constexpr int count = 31, pairs = 27;
    static constexpr double spacing = 15, leg = 42, stop = 32, bend = 0.31;
    static constexpr double dt = 1.0 / 120;
    std::array<Vec, count> body{};
    std::array<std::array<Foot, 2>, pairs> feet{};
    std::array<Spring, 2> feelers{};
    Spring gaze, neck, speed;
    double time{}, heading{}, travel{};
    int grip = -1;

    explicit Animal(Vec head);
    void tick(Vec target);
    void grab(Vec point);
    void release();
    double orientation(int i) const;
    Vec center() const;
    bool resting() const;

  private:
    std::array<Vec, count> previous{};
    Vec gripOffset{};
    double yawRate{}, gripAngle{};
    void walk(Vec target);
    void hang(Vec point);
    void posture(Vec target);
    void stepFeet(double distance, bool reset);
};
} // namespace pet
