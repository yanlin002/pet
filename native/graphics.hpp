#pragma once
#include "motion.hpp"
#include <windows.h>
#include <dcomp.h>
#include <wrl/client.h>

namespace pet {
class Graphics {
    HWND window;
    Microsoft::WRL::ComPtr<ID2D1DCRenderTarget> software;
    void drawSoftware(const Animal& animal, POINT origin);
    Microsoft::WRL::ComPtr<IDCompositionDesktopDevice> device;
    Microsoft::WRL::ComPtr<IDCompositionTarget> target;
    Microsoft::WRL::ComPtr<IDCompositionVisual2> visual;
    Microsoft::WRL::ComPtr<IDCompositionSurface> surface;
    Microsoft::WRL::ComPtr<ID2D1SolidColorBrush> brush;

  public:
    // 450 px maximum spine span + room for feet, antennae and glow.
    static constexpr int size = 608;
    Graphics(HWND hwnd, bool compatibility);
    void draw(const Animal& animal, POINT origin);
};
} // namespace pet
