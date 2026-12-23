#pragma once

#include "motion.hpp"
#include <cstdint>

namespace pet {
struct Ink {
    std::uint32_t rgb;
    float alpha = 1;
};

// All geometry is in physical desktop pixels. The backend supplies just
// lines and discs; translucent strokes give a halo without a blur filter.
template <class Canvas> void paint(Canvas& c, const Animal& a) {
    constexpr Ink ice{0xd9fbff}, core{0x081925}, rim{0x76e6ff};
    constexpr Ink glow{0x14c8ff, 0.085f};
    for (int i = 1; i < a.count; ++i) {
        c.line(a.body[i - 1], a.body[i], 26, {0x12bcff, 0.035f});
        c.line(a.body[i - 1], a.body[i], 15, glow);
        c.line(a.body[i - 1], a.body[i], 3, rim);
        c.line(a.body[i - 1], a.body[i], 1, ice);
    }

    for (int i = 0; i < a.pairs; ++i) {
        for (const Foot& f : a.feet[i]) {
            const float lift = float(std::sin(f.progress * pi));
            const Ink chitin{0xbaf3ff, 0.80f + 0.20f * lift};
            c.line(a.body[i + 2], f.root, 2.2, rim);
            c.line(f.root, f.knee, 1.8, chitin);
            c.line(f.knee, f.ankle, 1.35, chitin);
            c.line(f.ankle, f.toe, 1.05, chitin);
            c.dot(f.knee, 1.5, ice);
            c.dot(f.ankle, 1.1, rim);
            c.dot(f.toe, 3 + lift, glow);
            c.dot(f.toe, 1.35 + 0.4 * lift, ice);
        }
    }

    const Vec tail = a.body.back();
    for (int side : {-1, 1}) {
        const double angle = a.orientation(a.count - 1) + pi + side * 0.46;
        const Vec joint = tail + axis(angle) * 18;
        c.line(tail, joint, 2, rim);
        c.line(joint, joint + axis(angle - side * 0.3) * 16, 1.2, ice);
    }

    // Tapered carapace with a lit anterior edge on each segment.
    for (int i = a.count - 1; i > 0; --i) {
        const Vec center = a.body[i];
        const Vec front = axis(a.orientation(i));
        const Vec side = front.normal();
        const double r = 6.4 + 0.85 * std::sin(i * pi / a.count) - 2.9 * std::pow(double(i) / a.count, 5);
        c.dot(center, r + 0.7, rim);
        c.dot(center, r - 0.6, core);
        c.dot(center + front * 1.5, r * 0.59, {0x125675});
        c.line(center + front * (r * 0.65) - side * (r * 0.47),
               center + front * (r * 0.65) + side * (r * 0.47), 1.3, ice);
        c.dot(center - front * 2.7, 1.1, ice);
    }

    const Vec head = a.body[0];
    const double yaw = a.orientation(0) + a.neck.value;
    const Vec forward = axis(yaw);
    const Vec side = forward.normal();
    c.dot(head, 18, glow);
    c.dot(head, 12, glow);
    c.dot(head, 10, rim);
    c.dot(head, 8.7, core);
    for (int j = 0; j < 2; ++j) {
        const int sign = j * 2 - 1;
        const Vec eye = head + forward * 4 + side * (sign * 4.3);
        c.dot(eye, 2.95, ice);
        c.dot(eye + axis(yaw + a.gaze.value - a.neck.value) * 1.24, 1.52, core);
        Vec last = head + forward * 7 + side * (sign * 5);
        for (int k = 0; k < 9; ++k) {
            const double angle = yaw + a.feelers[j].value + sign * (0.36 - k * 0.085);
            const Vec next = last + axis(angle) * 4.7;
            c.line(last, next, 1.8 - k * 0.11, ice);
            last = next;
        }
        c.dot(last, 5, glow);
        c.dot(last, 2, {0xffd99b});
    }
}
} // namespace pet
