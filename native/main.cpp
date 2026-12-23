#include "graphics.hpp"

#include <shellapi.h>
#include <chrono>
#include <cwchar>
#include <optional>

namespace {
using namespace pet;
using Clock = std::chrono::steady_clock;
constexpr UINT trayMessage = WM_APP + 1;
enum Command { roam = 1, click, follow, lift, pausePet, quit };

Vec cursor() {
    POINT p{};
    GetCursorPos(&p);
    return {double(p.x), double(p.y)};
}

RECT monitor(Vec p) {
    MONITORINFO info{};
    info.cbSize = sizeof(info);
    GetMonitorInfoW(MonitorFromPoint({LONG(p.x), LONG(p.y)}, MONITOR_DEFAULTTONEAREST), &info);
    return info.rcMonitor;
}

Vec spawn() {
    const auto r = monitor(cursor());
    return {r.left + (r.right - r.left) * 0.59, r.top + (r.bottom - r.top) * 0.5};
}

struct App {
    HWND hwnd{};
    NOTIFYICONDATAW tray{};
    UINT taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");
    std::optional<Graphics> graphics;
    Animal animal{spawn()};
    Vec target = cursor();
    Command mode = follow;
    bool paused{}, raw{}, compatibility{}, dirty = true;
    double accumulator{};
    Clock::time_point last = Clock::now(), active = last;
    POINT origin{};
    HANDLE timer{};

    ~App() {
        if (timer)
            CloseHandle(timer);
    }

    void init() {
        RAWINPUTDEVICE mouse{1, 2, RIDEV_INPUTSINK, hwnd};
        raw = RegisterRawInputDevices(&mouse, 1, sizeof(mouse)) != FALSE;
        tray.cbSize = sizeof(tray);
        tray.hWnd = hwnd;
        tray.uID = 1;
        tray.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
        tray.uCallbackMessage = trayMessage;
        tray.hIcon = LoadIconW(nullptr, IDI_APPLICATION);
        lstrcpyW(tray.szTip, L"Centipede · 右键控制 / Ctrl+Alt+Q 退出");
        const bool icon = Shell_NotifyIconW(NIM_ADD, &tray) != FALSE;
        constexpr UINT mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
        if (!RegisterHotKey(hwnd, quit, mods, 'Q') && !icon)
            throw E_FAIL;
        RegisterHotKey(hwnd, roam, mods, '1');
        RegisterHotKey(hwnd, click, mods, '2');
        RegisterHotKey(hwnd, follow, mods, '3');
        RegisterHotKey(hwnd, lift, mods, 'P');
        graphics.emplace(hwnd, compatibility);
    }

    void command(int id) {
        const Vec p = cursor();
        if (id == quit) {
            PostQuitMessage(0);
            return;
        }
        if (id == pausePet) {
            paused = !paused;
        } else if (id == lift) {
            paused = false;
            if (animal.grip >= 0) {
                animal.release();
                target = p;
            } else {
                animal.grab(p);
            }
        } else if (id >= roam && id <= follow) {
            if (animal.grip >= 0)
                animal.release();
            mode = Command(id);
            target = mode == click ? animal.body.front() : p;
            paused = false;
        }
        dirty = true;
    }

    void menu() {
        HMENU list = CreatePopupMenu();
        if (!list)
            return;
        const auto add = [&](Command id, const wchar_t* name, bool selected = false) {
            AppendMenuW(list, MF_STRING | (selected ? MF_CHECKED : 0), id, name);
        };
        add(follow, L"跟随鼠标\tCtrl+Alt+3", mode == follow);
        add(click, L"点击前往\tCtrl+Alt+2", mode == click);
        add(roam, L"自由爬行\tCtrl+Alt+1", mode == roam);
        AppendMenuW(list, MF_SEPARATOR, 0, nullptr);
        add(lift, animal.grip >= 0 ? L"放下\tCtrl+Alt+P" : L"提起\tCtrl+Alt+P");
        add(pausePet, paused ? L"继续" : L"暂停");
        add(quit, L"退出\tCtrl+Alt+Q");
        POINT p{};
        GetCursorPos(&p);
        SetForegroundWindow(hwnd);
        const int id = TrackPopupMenu(list, TPM_RETURNCMD | TPM_RIGHTBUTTON, p.x, p.y, 0, hwnd, nullptr);
        DestroyMenu(list);
        PostMessageW(hwnd, WM_NULL, 0, 0);
        if (id)
            command(id);
    }

    void input(HRAWINPUT event) {
        if (paused)
            return;
        if (mode == follow || animal.grip >= 0) {
            dirty = true;
        } else if (mode == click) {
            RAWINPUT data{};
            UINT bytes = sizeof(data);
            if (GetRawInputData(event, RID_INPUT, &data, &bytes, sizeof(RAWINPUTHEADER)) == sizeof(data) &&
                data.header.dwType == RIM_TYPEMOUSE &&
                (data.data.mouse.usButtonFlags & RI_MOUSE_LEFT_BUTTON_DOWN)) {
                target = cursor();
                dirty = true;
            }
        }
    }

    void draw() {
        // Keep the window still while the animal fits, then move it in
        // whole pixels. Local D2D coordinates retain subpixel motion.
        constexpr int half = Graphics::size / 2;
        const Vec center = animal.center();
        if (!IsWindowVisible(hwnd) || std::abs(center.x - origin.x - half) > 18 ||
            std::abs(center.y - origin.y - half) > 18) {
            origin = {LONG(std::round(center.x)) - half, LONG(std::round(center.y)) - half};
            // UpdateLayeredWindow moves the compatibility window atomically.
            if (!compatibility || !IsWindowVisible(hwnd)) {
                if (!SetWindowPos(hwnd, HWND_TOPMOST, origin.x, origin.y, Graphics::size, Graphics::size,
                                  SWP_NOACTIVATE | SWP_SHOWWINDOW))
                    throw HRESULT_FROM_WIN32(GetLastError());
            }
        }
        try {
            graphics->draw(animal, origin);
        } catch (HRESULT) {
            // Rebuild the full device tree once after a display/driver reset.
            graphics.reset();
            graphics.emplace(hwnd, compatibility);
            graphics->draw(animal, origin);
        }
    }

    void frame(Clock::time_point now) {
        const double elapsed = std::chrono::duration<double>(now - last).count();
        last = now;
        if (paused)
            return;
        if (!raw && mode == click && (GetAsyncKeyState(VK_LBUTTON) & 0x8000))
            target = cursor();
        if (animal.grip >= 0 || mode == follow)
            target = cursor();
        if (mode == roam && animal.grip < 0) {
            const auto r = monitor(animal.body[0]);
            target = {(r.right + r.left) * 0.5 + (r.right - r.left) * 0.36 * std::sin(animal.time * 0.39),
                      (r.bottom + r.top) * 0.5 + (r.bottom - r.top) * 0.33 * std::sin(animal.time * 0.63)};
        }
        accumulator += std::min(elapsed, 0.10);
        while (accumulator >= Animal::dt) {
            animal.tick(target);
            accumulator -= Animal::dt;
        }
        if (dirty || !animal.resting())
            active = now;
        dirty = false;
        draw();
    }

    int loop() {
        // A one-shot timer caps rendering independently of mouse report rate.
        // When settled we can sleep until the next input message.
        timer =
            CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
        if (!timer)
            timer = CreateWaitableTimerW(nullptr, FALSE, nullptr);
        if (!timer)
            throw E_FAIL;
        auto next = Clock::now();
        MSG msg{};
        for (;;) {
            while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
                if (msg.message == WM_QUIT) {
                    return int(msg.wParam);
                }
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            const auto now = Clock::now();
            const bool quiet = raw && mode != roam && now - active > std::chrono::seconds(8);
            if (paused || (quiet && !dirty)) {
                WaitMessage();
                last = Clock::now() - std::chrono::milliseconds(9);
                next = last;
                continue;
            }
            if (now >= next || (dirty && now - active > std::chrono::milliseconds(200))) {
                frame(now);
                const bool idle =
                    animal.resting() && mode != roam && now - active > std::chrono::milliseconds(400);
                next = now + std::chrono::microseconds(idle ? (raw ? 100000 : 33333) : 16667);
            }
            LARGE_INTEGER due{};
            due.QuadPart = -std::max<LONGLONG>(
                1, std::chrono::duration_cast<std::chrono::nanoseconds>(next - Clock::now()).count() / 100);
            if (!SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE))
                throw E_FAIL;
            if (MsgWaitForMultipleObjectsEx(1, &timer, INFINITE, QS_ALLINPUT, MWMO_INPUTAVAILABLE) ==
                WAIT_FAILED)
                throw HRESULT_FROM_WIN32(GetLastError());
        }
    }
};

LRESULT CALLBACK windowProc(HWND hwnd, UINT message, WPARAM w, LPARAM l) {
    auto* app = reinterpret_cast<App*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (!app)
        return DefWindowProcW(hwnd, message, w, l);
    if (message == app->taskbarCreated && message != 0) {
        Shell_NotifyIconW(NIM_ADD, &app->tray);
        return 0;
    }
    switch (message) {
    case WM_NCHITTEST:
        return HTTRANSPARENT;
    case WM_MOUSEACTIVATE:
        return MA_NOACTIVATE;
    case WM_INPUT:
        app->input(reinterpret_cast<HRAWINPUT>(l));
        break; // DefWindowProc cleans up foreground Raw Input
    case WM_HOTKEY:
        app->command(int(w));
        return 0;
    case trayMessage:
        if (l == WM_RBUTTONUP || l == WM_LBUTTONUP)
            app->menu();
        return 0;
    case WM_DISPLAYCHANGE:
        app->animal = Animal(spawn());
        app->target = cursor();
        app->dirty = true;
        return 0;
    case WM_CLOSE:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, message, w, l);
}
} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR args, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    const wchar_t* name = L"Centipede.Native.Overlay";
    if (FindWindowW(name, nullptr))
        return 0;
    WNDCLASSW wc{};
    wc.hInstance = instance;
    wc.lpszClassName = name;
    wc.lpfnWndProc = windowProc;
    if (!RegisterClassW(&wc))
        return 1;
    const HRESULT com = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(com))
        return 1;
    App app;
    app.compatibility = std::wcscmp(args, L"--compat") == 0;
    int result = 1;
    try {
        const DWORD style = WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT |
                            WS_EX_LAYERED | (app.compatibility ? 0 : WS_EX_NOREDIRECTIONBITMAP);
        app.hwnd = CreateWindowExW(style, name, L"Centipede", WS_POPUP, 0, 0, Graphics::size, Graphics::size,
                                   nullptr, nullptr, instance, nullptr);
        if (!app.hwnd || (!app.compatibility && !SetLayeredWindowAttributes(app.hwnd, 0, 255, LWA_ALPHA)))
            throw HRESULT_FROM_WIN32(GetLastError());
        SetWindowLongPtrW(app.hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(&app));
        app.init();
        result = app.loop();
    } catch (HRESULT hr) {
        wchar_t error[192]{};
        swprintf(error, 192, L"Centipede 启动或绘制失败 (0x%08lX) %ls", static_cast<unsigned long>(hr),
                 app.compatibility ? L"" : L"请尝试 Centipede.exe --compat");
        MessageBoxW(nullptr, error, L"Centipede", MB_OK | MB_ICONERROR);
    }
    Shell_NotifyIconW(NIM_DELETE, &app.tray);
    app.graphics.reset();
    if (app.hwnd)
        DestroyWindow(app.hwnd);
    CoUninitialize();
    return result;
}
