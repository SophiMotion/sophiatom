# MakerFire Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 可烧录的 C6 离线 Wi-Fi 小车和同步动作网页。
**Architecture:** 独立控制核心、PWM安全任务、HTTP控制接口、内嵌网页与代码绘制三维模型。
**Tech Stack:** Arduino ESP32 3.1.1, C++11, HTML/CSS/JS Canvas, Node 内置工具。
**Spec:** design.md

## Global Constraints
- J7 GPIO19 左轮，J8 GPIO20 右轮；Wi-Fi离线访问；不依赖CDN。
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
- [x] 4. 内嵌资源生成、实际C6编译、交付源码/固件与中文使用说明。

## Ledger
- 用户已授权整合实现并确认接线；技术和外观细节由实现者决定。
- 本目录无现有代码或Git仓库，先在授权工作区构建验证，再复制到用户指定目录。
- 复核后修复：失效令牌须强制停车、快速重新按键不得隐藏仍活动的控制、抢控被拒绝的手机不得触发全局急停。新增回归用例已通过。
- 模型采用无外部依赖的WebGL深度渲染，支持Canvas降级。保留简化积木外形，避免大体积模型与贴图；手机和桌面均已检查。
- 最终编译：Arduino ESP32 3.1.1，XIAO_ESP32C6，999813 bytes程序、42368 bytes静态RAM；合并固件4MB。5项JS回归、C++控制测试、浏览器交互/动画验证通过。未烧录实物。
