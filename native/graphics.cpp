#include "graphics.hpp"
#include "paint.hpp"
#include <d3d11.h>

namespace pet {
namespace {
void check(HRESULT code) {
    if (FAILED(code))
        throw code;
}

D2D1_POINT_2F point(Vec p) { return {float(p.x), float(p.y)}; }

struct Canvas {
    ID2D1RenderTarget* ctx;
    ID2D1SolidColorBrush* brush;
    void line(Vec a, Vec b, double width, Ink ink) {
        brush->SetColor(D2D1::ColorF(ink.rgb, ink.alpha));
        ctx->DrawLine(point(a), point(b), brush, float(width));
    }
    void dot(Vec center, double r, Ink ink) {
        brush->SetColor(D2D1::ColorF(ink.rgb, ink.alpha));
        ctx->FillEllipse({point(center), float(r), float(r)}, brush);
    }
};
} // namespace

Graphics::Graphics(HWND hwnd, bool compatibility) : window(hwnd) {
    using Microsoft::WRL::ComPtr;
    ComPtr<ID2D1Factory1> factory;
    check(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, factory.GetAddressOf()));
    if (compatibility) {
        const auto props = D2D1::RenderTargetProperties(
            D2D1_RENDER_TARGET_TYPE_SOFTWARE,
            D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
        check(factory->CreateDCRenderTarget(&props, &software));
        check(software->CreateSolidColorBrush(D2D1::ColorF(0u), &brush));
        return;
    }
    ComPtr<ID3D11Device> gpu;
    for (auto driver : {D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP}) {
        const HRESULT hr = D3D11CreateDevice(nullptr, driver, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                                             nullptr, 0, D3D11_SDK_VERSION, &gpu, nullptr, nullptr);
        if (SUCCEEDED(hr))
            break;
        if (driver == D3D_DRIVER_TYPE_WARP)
            check(hr);
    }
    ComPtr<IDXGIDevice> dxgi;
    check(gpu.As(&dxgi));
    ComPtr<ID2D1Device> d2d;
    check(factory->CreateDevice(dxgi.Get(), &d2d));
    check(DCompositionCreateDevice2(d2d.Get(), IID_PPV_ARGS(&device)));
    check(device->CreateTargetForHwnd(window, TRUE, &target));
    check(device->CreateVisual(&visual));
    check(device->CreateSurface(size, size, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_ALPHA_MODE_PREMULTIPLIED,
                                &surface));
    check(visual->SetContent(surface.Get()));
    check(target->SetRoot(visual.Get()));
}

void Graphics::draw(const Animal& animal, POINT origin) {
    if (software)
        return drawSoftware(animal, origin);
    // DirectComposition owns BeginDraw/EndDraw on the D2D context. Its
    // backing texture can be shared with other visuals, hence the offset.
    Microsoft::WRL::ComPtr<ID2D1DeviceContext> ctx;
    POINT offset{};
    check(surface->BeginDraw(nullptr, IID_PPV_ARGS(&ctx), &offset));
    ctx->SetDpi(96, 96);
    ctx->SetTransform(D2D1::Matrix3x2F::Translation(float(offset.x - origin.x), float(offset.y - origin.y)));
    ctx->Clear(D2D1::ColorF(0u, 0.f));
    if (!brush)
        check(ctx->CreateSolidColorBrush(D2D1::ColorF(0u), &brush));
    Canvas canvas{ctx.Get(), brush.Get()};
    paint(canvas, animal);
    ctx.Reset();
    check(surface->EndDraw());
    check(device->Commit());
}

// A top-down premultiplied BGRA bitmap for machines without DirectComposition.
// Keep it allocated across frames and restore the original DC selection on exit.
struct Bitmap {
    HDC dc{};
    HBITMAP pixels{};
    HGDIOBJ previous{};
    ~Bitmap() {
        if (previous)
            SelectObject(dc, previous);
        if (pixels)
            DeleteObject(pixels);
        if (dc)
            DeleteDC(dc);
    }
    void allocate(int size) {
        BITMAPINFO bmi{};
        auto& h = bmi.bmiHeader;
        h.biSize = sizeof(h);
        h.biWidth = size;
        h.biHeight = -size;
        h.biPlanes = 1;
        h.biBitCount = 32;
        h.biCompression = BI_RGB;
        void* ptr{};
        dc = CreateCompatibleDC(nullptr);
        if (!dc)
            throw E_OUTOFMEMORY;
        pixels = CreateDIBSection(dc, &bmi, DIB_RGB_COLORS, &ptr, nullptr, 0);
        if (!pixels)
            throw E_OUTOFMEMORY;
        previous = SelectObject(dc, pixels);
        if (!previous)
            throw E_FAIL;
    }
};

void Graphics::drawSoftware(const Animal& animal, POINT origin) {
    static Bitmap bitmap;
    if (!bitmap.pixels)
        bitmap.allocate(size);
    RECT area{0, 0, size, size};
    check(software->BindDC(bitmap.dc, &area));
    software->BeginDraw();
    software->Clear(D2D1::ColorF(0u, 0.f));
    software->SetTransform(D2D1::Matrix3x2F::Translation(-float(origin.x), -float(origin.y)));
    Canvas canvas{software.Get(), brush.Get()};
    paint(canvas, animal);
    check(software->EndDraw());
    POINT src{};
    SIZE extent{size, size};
    BLENDFUNCTION blend{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    if (!UpdateLayeredWindow(window, nullptr, &origin, &extent, bitmap.dc, &src, 0, &blend, ULW_ALPHA))
        throw HRESULT_FROM_WIN32(GetLastError());
}
} // namespace pet
