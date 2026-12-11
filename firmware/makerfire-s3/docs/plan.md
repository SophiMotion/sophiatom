# MakerFire Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将复制的小车程序适配到 XIAO ESP32S3，保持离线 Wi-Fi 控制和同步动作网页。
**Architecture:** 独立控制核心、PWM安全任务、HTTP控制接口、内嵌网页与代码绘制三维模型。
**Tech Stack:** Arduino ESP32 3.1.1, C++11, HTML/CSS/JS Canvas, Node 内置工具。
**Spec:** design.md

## Global Constraints
- J7 D8/GPIO7 左轮，J8 D9/GPIO8 右轮；Wi-Fi离线访问；不依赖CDN。
- 450ms 指令过期停车并使令牌失效；拒绝乱序命令；中位参数范围1400..1600us。

## Review Focus
- 松手时旧网络包不能重新启动车轮。
- 页面切后台、网络丢失时独立任务能停车。
- 连续旋转舵机方向反置和中位漂移可校准。
- 手机竖屏无横向溢出，触摸离开方向键后停止。
- 所有资源内嵌，编译和浏览器预览使用同一源码。

## Tasks
- [x] 1. 控制核心与主机测试：混控、镜像PWM、过期/溢出计时、令牌/乱序拒绝。
- [x] 2. Arduino程序：热点、DNS、静态资源、严格参数验证、校准持久化、独立PWM任务。
- [x] 3. 页面与模型：原生控件、指令传输、触摸/键盘安全释放、换色、设置；浏览器验证。
- [x] 4. 更新S3引脚、板型、热点与说明；重新生成网页资源，实际S3编译后替换复制来的旧固件。

## Ledger
- 用户明确要求在 G:/ESP32/makerfire-s3 将已复制程序改为 Seeed Studio XIAO ESP32S3。保留现有界面和控制逻辑。
- 已备份原目录，在授权工作区修改与构建，验证后写回用户指定目录。
- 复核后修复：失效令牌须强制停车、快速重新按键不得隐藏仍活动的控制、抢控被拒绝的手机不得触发全局急停。新增回归用例已通过。
- 模型采用无外部依赖的WebGL深度渲染，支持Canvas降级。保留简化积木外形，避免大体积模型与贴图；手机和桌面均已检查。
- 本次实际S3构建结果以 firmware/build-info.txt 为准；已烧录并验证所连接的S3启动，实车舵机与供电负载仍需校准。
- XIAO_ESP32S3实际编译通过：程序922756/3342336字节，静态RAM44916/327680字节。C++控制测试、5项JS回归、S3页面提示与gzip资源一致性检查均通过。
- 上传排错：复现 esptool 4.8.1 在写入和哈希校验成功后的RTC WDT复位报错；使用已安装5.5.0验证上传/复位成功，COM38读取到 MakerFire ready | PWM OK。通过boards.local.txt仅替换XIAO_ESP32S3上传命令，并验证Arduino默认上传流程成功。C6上传命令保留平台默认。
