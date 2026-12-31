// Seeed Studio XIAO ESP32S3 / Arduino ESP32 3.x. Web assets are embedded in flash.
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <esp_system.h>
#include <errno.h>
#include "drive_core.h"
#include "web_assets.h"
#include "wifi_config.h"
#include "motion_program.h"
#include <esp_partition.h>

#if !defined(ARDUINO_XIAO_ESP32S3)
#error "Select Tools > Board > esp32 > XIAO_ESP32S3 for this sketch."
#endif

constexpr int LEFT_PIN = D8;   // XIAO ESP32S3 D8 / GPIO7 -> SERVO1_PWM -> J7
constexpr int RIGHT_PIN = D9;  // XIAO ESP32S3 D9 / GPIO8 -> SERVO2_PWM -> J8
static_assert(LEFT_PIN == 7 && RIGHT_PIN == 8, "Check XIAO ESP32S3 D8/D9 mapping.");
constexpr char AP_SSID[] = "MakerFire-S3";
constexpr char AP_PASSWORD[] = "makerfire88";
car::WifiCredentials apWifi{};
const IPAddress AP_IP(192, 168, 4, 1);
WebServer server(80);
DNSServer dns;
Preferences preferences;
portMUX_TYPE stateMux = portMUX_INITIALIZER_UNLOCKED;
car::ServoConfig config;
car::Lease lease;
car::UsbMotion usbMotion;
car::Wheels wheels{0, 0};
bool pwmReady = false;

// Only this task writes PWM after startup. HTTP/DNS cannot hold up the watchdog.
void motorTask(void *) {
  for (;;) {
    car::ServoConfig c;
    car::Wheels w;
    portENTER_CRITICAL(&stateMux);
    if (usbMotion.active()) usbMotion.tick(millis(), wheels);
    else if (lease.shouldStop(millis())) { wheels = {0, 0}; lease.revoke(); }
    c = config; w = wheels;
    portEXIT_CRITICAL(&stateMux);
    ledcWrite(LEFT_PIN, (uint32_t(car::pulse(w.left, c, c.leftReverse, true)) * 16384 + 10000) / 20000);
    ledcWrite(RIGHT_PIN, (uint32_t(car::pulse(w.right, c, c.rightReverse)) * 16384 + 10000) / 20000);
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void json(int code, const String &body) {
  server.sendHeader("Cache-Control", "no-store");
  server.send(code, "application/json; charset=utf-8", body);
}
bool number(const char *name, uint32_t &out, uint32_t maxValue = UINT32_MAX) {
  if (!server.hasArg(name)) return false;
  const String value = server.arg(name);
  if (value.isEmpty() || value.length() > 10) return false;
  for (size_t i = 0; i < value.length(); ++i) if (value[i] < '0' || value[i] > '9') return false;
  errno = 0; char *end;
  unsigned long parsed = strtoul(value.c_str(), &end, 10);
  if (errno || *end || parsed > maxValue) return false;
  out = static_cast<uint32_t>(parsed); return true;
}
bool signedNumber(const char *name, int &out) {
  if (!server.hasArg(name)) return false;
  String value = server.arg(name);
  if (value.isEmpty() || value.length() > 4) return false;
  size_t i = value[0] == '-' ? 1 : 0;
  if (i == value.length()) return false;
  for (; i < value.length(); ++i) if (value[i] < '0' || value[i] > '9') return false;
  out = value.toInt(); return out >= -100 && out <= 100;
}
void stopAll() {
  portENTER_CRITICAL(&stateMux);
  usbMotion.stop(wheels, "STOP ESTOP"); lease.revoke();
  portEXIT_CRITICAL(&stateMux);
}
String configJson() {
  car::ServoConfig c;
  portENTER_CRITICAL(&stateMux); c = config; portEXIT_CRITICAL(&stateMux);
  return "{\"leftNeutral\":" + String(c.leftNeutral) + ",\"rightNeutral\":" + String(c.rightNeutral)
    + ",\"maxDelta\":" + String(c.maxDelta) + ",\"deadband\":" + String(c.deadband)
    + ",\"leftReverse\":" + String(c.leftReverse ? "true" : "false")
    + ",\"rightReverse\":" + String(c.rightReverse ? "true" : "false") + "}";
}
void status() {
  car::Wheels w;
  portENTER_CRITICAL(&stateMux); w = wheels; portEXIT_CRITICAL(&stateMux);
  json(200, "{\"ready\":" + String(pwmReady ? "true" : "false") + ",\"left\":" + String(w.left)
    + ",\"right\":" + String(w.right) + ",\"clients\":" + String(WiFi.softAPgetStationNum())
    + ",\"uptime\":" + String(millis() / 1000) + ",\"config\":" + configJson() + "}");
}
void session() {
  if (!pwmReady) { json(503, "{\"error\":\"PWM unavailable\"}"); return; }
  uint32_t oldToken = 0; number("token", oldToken);
  uint32_t token = esp_random(); if (!token) token = 1;
  bool busy = false;
  portENTER_CRITICAL(&stateMux);
  if (lease.timedOut(millis())) { wheels = {0, 0}; lease.revoke(); }
  if (usbMotion.active() || (lease.token && lease.token != oldToken)) busy = true;
  else if (lease.token) token = lease.token;
  else lease.claim(token, millis());
  portEXIT_CRITICAL(&stateMux);
  if (busy) json(409, "{\"error\":\"another controller is active\"}");
  else json(200, "{\"token\":" + String(token) + "}");
}
void control() {
  uint32_t token, seq, speed; int throttle, steer;
  if (!number("token", token) || !number("seq", seq) || !number("speed", speed, 100)
      || !signedNumber("throttle", throttle) || !signedNumber("steer", steer)) {
    json(400, "{\"error\":\"invalid command\"}"); return;
  }
  const car::Wheels next = car::mix(throttle, steer, speed);
  portENTER_CRITICAL(&stateMux);
  const bool accepted = pwmReady && !usbMotion.active() && lease.accept(token, seq, millis());
  if (accepted) wheels = next;
  portEXIT_CRITICAL(&stateMux);
  if (!accepted) { json(409, "{\"error\":\"expired token or stale sequence\"}"); return; }
  json(200, "{\"left\":" + String(next.left) + ",\"right\":" + String(next.right) + "}");
}
void saveConfig() {
  uint32_t left, right, delta, deadband, lr, rr;
  if (!number("leftNeutral", left, 1600) || left < 1400
      || !number("rightNeutral", right, 1600) || right < 1400
      || !number("maxDelta", delta, 400) || delta < 80
      || !number("deadband", deadband, 80) || deadband >= delta
      || !number("leftReverse", lr, 1) || !number("rightReverse", rr, 1)) {
    json(400, "{\"error\":\"invalid calibration\"}"); return;
  }
  car::ServoConfig c;
  c.leftNeutral = left; c.rightNeutral = right; c.maxDelta = delta; c.deadband = deadband;
  c.leftReverse = lr; c.rightReverse = rr;
  portENTER_CRITICAL(&stateMux);
  usbMotion.stop(wheels, "STOP CALIBRATION"); lease.revoke(); config = c;
  portEXIT_CRITICAL(&stateMux);
  bool ok = preferences.begin("makerfire", false);
  if (ok) {
    ok = preferences.putBytes("servo", &c, sizeof(c)) == sizeof(c);
    preferences.end();
  }
  if (!ok) { json(500, "{\"error\":\"settings active but flash save failed\"}"); return; }
  json(200, configJson());
}
void loadConfig() {
  if (!preferences.begin("makerfire", true)) return;
  car::ServoConfig c;
  if (preferences.getBytesLength("servo") == sizeof(c)) {
    preferences.getBytes("servo", &c, sizeof(c));
    if (c.leftNeutral >= 1400 && c.leftNeutral <= 1600 && c.rightNeutral >= 1400 && c.rightNeutral <= 1600
        && c.maxDelta >= 80 && c.maxDelta <= 400 && c.deadband >= 0 && c.deadband <= 80) config = c;
  }
  preferences.end();
}
void loadWifiConfig() {
  memcpy(apWifi.ssid, AP_SSID, sizeof(AP_SSID));
  memcpy(apWifi.password, AP_PASSWORD, sizeof(AP_PASSWORD));
  const auto *partition = esp_partition_find_first(static_cast<esp_partition_type_t>(0x40), ESP_PARTITION_SUBTYPE_ANY, "makerwifi");
  uint8_t record[112]; car::WifiCredentials candidate{};
  if (partition && partition->size >= sizeof(record)
      && esp_partition_read(partition, 0, record, sizeof(record)) == ESP_OK
      && car::decodeWifiRecord(record, sizeof(record), candidate)) apWifi = candidate;
  uint8_t program[car::MOTION_LENGTH];
  if (partition && partition->size >= car::MOTION_OFFSET + sizeof(program)
      && esp_partition_read(partition, car::MOTION_OFFSET, program, sizeof(program)) == ESP_OK)
    usbMotion.program.load(program, sizeof(program));
}

// Never perform I/O inside the motor lock. Limit work per loop for HTTP fairness.
void pollUsb() {
  static char buffer[48];
  static size_t length = 0;
  static bool discard = false;
  const char *message;
  portENTER_CRITICAL(&stateMux);
  message = usbMotion.notice;
  usbMotion.notice = nullptr;
  portEXIT_CRITICAL(&stateMux);
  if (message) Serial.println(message);
  for (int i = 0; i < 64 && Serial.available(); ++i) {
    const int c = Serial.read();
    if (c == '\n') {
      if (length && !discard) {
        buffer[length] = '\0';
        portENTER_CRITICAL(&stateMux);
        message = pwmReady ? usbMotion.command(buffer, millis(), wheels, lease) : "ERR PWM";
        portEXIT_CRITICAL(&stateMux);
        if (message) Serial.println(message);
      }
      length = 0;
      discard = false;
    } else if (c != '\r' && !discard) {
      if (c < 32 || c > 126 || length >= sizeof(buffer) - 1) {
        discard = true;
        portENTER_CRITICAL(&stateMux);
        if (usbMotion.active()) usbMotion.stop(wheels, "ERR FRAME");
        portEXIT_CRITICAL(&stateMux);
      } else buffer[length++] = char(c);
    }
  }
}
void setup() {
  Serial.begin(115200);
  loadWifiConfig();
  loadConfig();
  bool leftOK = ledcAttach(LEFT_PIN, 50, 14);
  bool rightOK = ledcAttach(RIGHT_PIN, 50, 14);
  if (leftOK) ledcWrite(LEFT_PIN, (uint32_t(config.leftNeutral) * 16384 + 10000) / 20000);
  if (rightOK) ledcWrite(RIGHT_PIN, (uint32_t(config.rightNeutral) * 16384 + 10000) / 20000);
  if (leftOK && rightOK) pwmReady = xTaskCreate(motorTask, "servo-watchdog", 4096, nullptr, 3, nullptr) == pdPASS;
  WiFi.mode(WIFI_AP);
  WiFi.softAPConfig(AP_IP, AP_IP, IPAddress(255,255,255,0));
  if (!WiFi.softAP(apWifi.ssid, apWifi.password, 6, false, 2)) {
    stopAll(); Serial.println("Wi-Fi AP failed"); return;
  }
  dns.start(53, "*", AP_IP);
  registerWebAssets(server);
  server.on("/api/status", HTTP_GET, status);
  server.on("/api/session", HTTP_POST, session);
  server.on("/api/control", HTTP_POST, control);
  server.on("/api/estop", HTTP_POST, [] { stopAll(); json(200, "{\"stopped\":true}"); });
  server.on("/api/config", HTTP_POST, saveConfig);
  server.on("/favicon.ico", HTTP_GET, [] { server.send(204); });
  server.onNotFound([] {
    if (server.uri().startsWith("/api/")) { json(404, "{\"error\":\"not found\"}"); return; }
    server.sendHeader("Location", "http://192.168.4.1/"); server.send(302, "text/plain", "Open controller");
  });
  server.begin();
  Serial.printf("\nMakerFire ready | PWM %s\nWi-Fi: %s\nPassword: %s\nhttp://192.168.4.1/\n", pwmReady ? "OK" : "FAILED", apWifi.ssid, apWifi.password);
}
void loop() {
  pollUsb();
  dns.processNextRequest(); server.handleClient(); delay(2);
}
