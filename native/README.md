# Centipede · Windows 原生桌宠

适用于 Windows 10 1803 及以上版本、Windows 11 的 x64 桌面。解压后运行 `Centipede.exe`，鼠标移动时蜈蚣会自动跟随。默认置顶、点击穿透。无需 Node.js 或管理员权限。

## 操作

在通知区域单击或右击 Centipede 图标打开菜单，可暂停、继续或退出。快捷键被其他程序占用时，请使用菜单。

| 快捷键 | 功能 |
| --- | --- |
| Ctrl + Alt + 3 | 跟随鼠标，靠近后停下并观察 |
| Ctrl + Alt + 2 | 鼠标左键点击哪里就向哪里爬，点击也会传给下方程序 |
| Ctrl + Alt + 1 | 在当前显示器上自由爬行 |
| Ctrl + Alt + P | 把指针放在想提起的体节上，按一次提起，移动鼠标，再按一次放下 |
| Ctrl + Alt + Q | 退出 |

**兼容模式** 如果默认模式出现黑底、窗口不可见或绘制失败，请先退出已运行的实例，再双击下载包里的 `Start-compat.cmd` 或从 PowerShell 执行 `.\Centipede.exe --compat`。同一桌面只启动一个实例。应用不写入启动项。

## 原理

- `motion.cpp` 使用 120 Hz 固定模拟步长。视线、触角、颈部和速度各自使用阻尼弹簧。身体用带惯性的逐节长度和弯曲约束。提起时从抓取点向两端解算重力与惯性。
- 31 节身体、27 对步足。步态相位跟随实际位移，支撑脚锁定在桌面坐标，抬脚时预测落点并解析求解三段腿。
- `paint.hpp` 定义几何图形和配色。`graphics.cpp` 默认用 Direct2D 和 DirectComposition，硬件设备创建失败时尝试 WARP。兼容模式使用 Direct2D 软件绘制与 UpdateLayeredWindow。
- `main.cpp` 使用随身体移动的 608 × 608 物理像素窗口。运动目标为 60 fps，跟随或点击模式下静止约 0.4 秒后降到 10 fps，静止 8 秒后停画，输入唤醒。Raw Input 仅注册鼠标，注册失败则降级为光标采样，静止时约 30 fps。快捷键由 RegisterHotKey 注册。
- 这是独立的原生实现。根目录保留 Electron 版。原生版暂未提供旧版参数滑块，运动参数在 `motion.hpp` 和 `motion.cpp` 中。

## 构建与测试

在仓库根目录运行以下命令。Windows 下使用 Visual Studio 2022 的 C++ 桌面开发工具、Windows SDK 和 CMake 3.20 以上版本。

```powershell
cmake -S native -B native/build -G "Visual Studio 17 2022" -A x64
cmake --build native/build --config Release
ctest --test-dir native/build -C Release --output-on-failure
.\native\build\Release\Centipede.exe
```

Linux 下可测试相同的运动核心和绘制边界。

```sh
cmake -S native -B native/build -DCMAKE_BUILD_TYPE=Release
cmake --build native/build
ctest --test-dir native/build --output-on-failure
```

交叉编译 Windows 版本需要 LLVM-MinGW 的 UCRT x64 工具链和 Ninja。

```sh
cmake -S native -B native/build-win -G Ninja -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-clang++ -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF
cmake --build native/build-win
```

### Windows 实机验收

1. 分别用默认模式和兼容模式启动，确认只有宠物可见，能穿透窗口点击桌面。
2. 移动、掉头、停留，再唤醒。测试多显示器负坐标、不同缩放和显示设置变化。
3. 切换三种移动模式，在头部和中段分别提起、放下，确认恢复爬行。
4. 检查托盘、暂停、退出和快捷键冲突。使用任务管理器分别记录活动和静止后的 CPU、GPU 与工作集。
