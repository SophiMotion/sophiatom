# MakerFire · XIAO ESP32S3 Wi-Fi 小车

适配 **Seeed Studio XIAO ESP32S3（标准版）**。沿用小车底板的 D8、D9 焊盘位置：J7 为左轮、J8 为右轮。使用两个 **360°连续旋转舵机**：脉宽控制方向与速度，不能按角度定位。

## 直接使用

1. Arduino IDE 打开 `makerfire-s3.ino`，文件须放在同名的 `makerfire-s3` 文件夹中。开发板管理器安装 **esp32 by Espressif Systems 3.x**，选择 **XIAO_ESP32S3** 和实际串口。构建使用 3.1.1、Flash 8MB、默认8MB分区；USB CDC On Boot 保持 Enabled。本程序不依赖 PSRAM，保持 Disabled 即可。
2. 点击上传。所有网页资源已内嵌在 `web_assets.h`，不需要安装额外 Arduino 库，也不需要上传 LittleFS。
3. 小车上电后，手机连接 Wi-Fi：**MakerFire-S3**，密码：**makerfire88**。
4. 浏览器打开 **http://192.168.4.1/**。手机提示此 Wi-Fi 无互联网时，选择保持连接。如果自动弹出的登录小窗操作不便，改用系统浏览器手动打开该网址。
5. **先架空车轮校准，再落地测试**。按住方向键行驶，松手停车。中心“停止”会立即停止所有控制；两侧按钮是原地左右旋转。

这里“登录网址”是打开本地控制页，不另外设置账号。Wi-Fi 密码负责连接访问。热点名称和密码在 `makerfire-s3.ino` 开头修改；密码至少8位。

S3 使用包装附带的外接天线，请安装到板上的天线接口。这里没有启用摄像头、麦克风或SD卡。如果使用 Sense 扩展板，D8/D9 与其SD卡总线共用，不要同时初始化SD卡功能。

## 接线

| 功能 | 接口 | XIAO 引脚 | GPIO |
|---|---|---|---|
| 左轮信号 | J7 的1脚 SERVO1_SIG | D8 | 7 |
| 右轮信号 | J8 的1脚 SERVO2_SIG | D9 | 8 |
| 两路舵机电源 | J7/J8 的2脚 | 5V_SERVO | 原理图5V电源 |
| 两路舵机地 | J7/J8 的3脚 | GND | 共地 |

按原理图给舵机提供独立的5V供电并与S3共地。这里沿用图中的电源设计；舵机不由GPIO或3V3脚供电。图中标注的电池输入为单节1S，不能直接接2S电池。

## 第一次校准

右上角齿轮打开“小车设置”。打开设置会释放本页面的行驶控制；保存参数时小车会停车，并将参数写入NVS，断电保留。

- **停止时还慢慢转**：微调对应的“停止脉宽”，默认1500μs，范围1400–1600μs。每次改1–2μs，保存并观察。两只舵机的最佳中位可能不同。
- **前进时某轮方向反了**：切换对应轮子的“方向反转”。默认左轮不反转、右轮反转，适配左右镜像安装。
- **低速不启动**：逐步增加“低速起转补偿”，默认40μs。它影响非零速度，不改变停止脉宽。
- **速度过快**：先调低主页速度；必要时调低“最大脉宽偏移”，默认350μs、范围80–400μs。

网页显示的百分比是控制输出，不是测量的真实速度。360°舵机的转速与负载、供电和个体差异有关，直行跑偏需结合左右中位及机械情况校准。

## 网页与模型

整体使用深灰、灰白文字和绿色反馈。上方为代码构建的简化积木小车：车身、顶板、前端积木、竖板、两个驱动轮和后方支撑轮。外观参考所附模型，采用更轻量的低多边形几何，未导入原始CAD模型。

- 前进/后退时左右轮同步转动，地面网格产生相应运动；转向和原地旋转按左右轮差速展示。
- 可拖动模型改变观察角度，点“重置视角”恢复观察视角。
- 四种预设车身颜色和“+”自定义颜色；配色保存在当前手机浏览器。
- 模型表示已确认的输出指令，**不是实际位置、实际轮速或舵机角度的传感器反馈**。
- 兼容鼠标、触屏；键盘方向键控制，A/D原地转向，空格停止。
- 支持减少动态效果的系统偏好。WebGL不可用时降级为Canvas渲染。

## 停车机制

- 网页按键释放、指针离开按键、触摸取消、页面切后台或失去焦点时，发送停止指令。
- 按住期间每120ms更新指令。独立FreeRTOS任务每10ms检查；450ms没有有效指令，输出两轮校准后的停止脉宽并撤销令牌。
- 控制令牌与递增序号拒绝旧包，避免“松手停止之后，延迟的前进包又生效”。令牌过期后必须重新按键。
- 同一时间一个页面持有控制租约。另一手机的普通行驶请求会被拒绝；任何已连接手机都可点中心停止按钮。

停车是发送舵机停止脉宽，不是断开舵机电源。实车能否完全静止取决于中位校准。

## 文件与固件

| 文件 | 用途 |
|---|---|
| `makerfire-s3.ino` | S3热点、DNS、HTTP接口、PWM任务和校准存储 |
| `drive_core.h` | 差速混控、PWM映射、控制令牌与超时逻辑 |
| `web/` | 可修改的HTML/CSS/JS源码 |
| `web_assets.h` | 生成的压缩网页，直接编译进Flash |
| `tools/embed.mjs` | 修改网页后运行 `node tools/embed.mjs`，重新生成内嵌资源 |
| `tools/preview.mjs` | 电脑端预览：`node tools/preview.mjs`，打开 http://127.0.0.1:8765/ |
| `firmware/makerfire-s3-merged.bin` | XIAO ESP32S3 8MB配置的合并固件，烧录地址0x0 |
| `firmware/makerfire-s3-app.bin` | 应用分区固件，供熟悉分区布局的人使用，不能代替合并固件烧到0x0 |

预览服务器模拟舵机API，用于界面检查，**不连接实际小车**。手机使用的是S3内置服务器。用Arduino源码上传最直接；如果用合并固件烧录工具，请选择ESP32-S3与正确串口，使用8MB配置。固件与USB串口芯片架构应匹配。

命令行编译：`arduino-cli compile --fqbn esp32:esp32:XIAO_ESP32S3 makerfire-s3`。首次切换芯片需要重新构建对应核心和库；以后保持板型和编译选项一致可复用构建缓存。

## 已验证与待实测

本版本已用 Arduino ESP32 3.1.1 以 XIAO_ESP32S3 目标编译通过：程序922756字节，占应用分区27%；静态RAM44916字节，占13%。构建结果记录在 `firmware/build-info.txt`。C++控制测试及5项JS回归测试通过，S3网页提示和内嵌压缩资源一致性检查通过。控制网页沿用原版本，仅更新热点与板型/引脚提示。

已在电脑连接的 XIAO ESP32S3 上完成烧录、哈希校验和复位，读取到 `MakerFire ready | PWM OK` 启动日志。尚未测量实际PWM或实测舵机停止点、左右转向、电源负载与手机热点连接；首次使用按上面的架空流程确认。

## 本机上传错误修复

本机旧版 esptool 4.8.1 在 S3 已完成写入和校验后，会在 `Hard resetting with RTC WDT` 阶段报 `Cannot configure port`。已改用电脑原有的 **esptool 5.5.0**，完整上传及复位返回成功，并确认程序启动。

- 当前串口为 **COM38**；更换USB插口后，以电脑实际识别的串口为准。
- Arduino IDE 重开后继续选择 **XIAO_ESP32S3**。USB Mode 选 **Hardware CDC and JTAG**，USB CDC On Boot 选 **Enabled**。
- 本机配置位置：`%LOCALAPPDATA%/Arduino15/packages/esp32/hardware/esp32/3.1.1/boards.local.txt`。只覆盖 XIAO_ESP32S3 的上传命令，其他开发板及编译工具保持原配置。
- 配置备份在 `tools/boards.local.txt`；调用的是本机已安装的 `G:/ESP32/Espressif/tools/python/v6.1/venv/Scripts/esptool.exe`。
- 该配置属于当前 **ESP32核心3.1.1** 和这台电脑，更新核心或更换电脑后需按新的安装位置重新核对。

参考：[Seeed XIAO ESP32S3 引脚与天线说明](https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/)、[Espressif LEDC API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/ledc.html)、[Espressif Wi-Fi AP API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html)。
