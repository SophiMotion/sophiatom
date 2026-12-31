import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileMotion, DEFAULT_PLAN, planText, timeline, validatePlan, generateFirmware, readArduinoPlan, xiaoC6Hardware} from '../src/control.mjs';
import {wheelPose} from '../src/motionPose.mjs';
import {encodeMotionProgram, decodeMotionProgram, MOTION_OFFSET, MOTION_FORMAT} from '../src/motionProgram.mjs';
import {prepareFirmware, configureFirmwareWifi, BrowserFlasher} from '../src/browserFlash.mjs';
import {decodeWifiConfig} from '../src/wifiConfig.mjs';

test('command diagnostics preserve original line numbers, including comments',()=>{
  assert.throws(()=>compileMotion('\n// Test\n drive(.2, .8);\nwait(2)'),{line:4});
  assert.throws(()=>compileMotion('// Test\n drive(.2, .8);\nstop()'),{line:2});
  assert.throws(()=>compileMotion('drive(.2, .8, 100)\ndrive(8, 0)'),{line:2});
});

test('Arduino PROGRAM edits sync the same plan and reject unrelated C++ or invalid speeds',()=>{
  const source=generateFirmware(DEFAULT_PLAN,xiaoC6Hardware());
  assert.deepEqual(readArduinoPlan(source,source),DEFAULT_PLAN);
  const updated=source.replace('{40, 40, 1500}', '{-50, 25, 1700}');
  assert.deepEqual(readArduinoPlan(updated,source)[0],{left:-.5,right:.25,ms:1700});
  assert.throws(()=>readArduinoPlan(source.replace('{40, 40, 1500}','{101, 10, 500}'),source),/速度/);
  assert.throws(()=>readArduinoPlan(source.replace('LEFT_PIN = 19','LEFT_PIN = 99'),source),/Arduino IDE/);
  assert.throws(()=>readArduinoPlan(source.replace('{40, 40, 1500}','{garbage}'),source),/动作表/);
});

test('scrubbed poses integrate forward, rotation, reverse and pauses',()=>{
  const steps=timeline(compileMotion('前进 1 秒，左转 1 秒，等待 1 秒，后退 1 秒'));
  const start=wheelPose(steps,0), straight=wheelPose(steps,1000), turn=wheelPose(steps,2000);
  assert.equal(start.forward,0);
  assert.equal(straight.lateral,0);
  assert.ok(straight.forward>0);
  assert.equal(straight.forward,turn.forward);
  assert.ok(turn.yaw>0);
  assert.deepEqual(wheelPose(steps,2700),turn);
  assert.ok(wheelPose(steps,4000).lateral>0);
  assert.deepEqual(wheelPose(steps,0),start);
});

test('USB plan storage bounds durations and signed percentages, rejects corruption',()=>{
  const full=validatePlan(Array.from({length:36},()=>({left:-1,right:1,ms:1250})));
  for(const plan of [DEFAULT_PLAN,full,compileMotion('stop()')]){
    const encoded=encodeMotionProgram(plan);
    assert.equal(encoded.length,160);
    assert.deepEqual(decodeMotionProgram(encoded),plan);
    encoded[87]^=1;
    assert.throws(()=>decodeMotionProgram(encoded),/校验/);
    assert.throws(()=>decodeMotionProgram(encoded.subarray(1)),/格式/);
  }
});

test('both packaged C6 and S3 load the edited source and hotspot into a verified mock flash',async()=>{
  const root=new URL('../public/',import.meta.url);
  const {firmwares}=JSON.parse(await readFile(new URL('firmware/catalog.json',root),'utf8'));
  assert.equal(firmwares.length,2);
  const plan=compileMotion('drive(-.35, .35)\nwait(600)\nstop()\nwait(350)\ndrive(.4,.4,1300)');
  for(const firmware of firmwares){
    assert.equal(firmware.motionFormat,MOTION_FORMAT);
    const original=await prepareFirmware(firmware,{baseUrl:root.href,fetcher:async url=>({ok:true,arrayBuffer:()=>readFile(url)})});
    const app=original.files[3].data;
    assert.ok(Buffer.from(app).includes('INFO WORKSHOP/1'));
    const wifi={ssid:'小车-07',password:'test-course-07'};
    const configured=await configureFirmwareWifi(original,wifi,plan);
    const changed=await configureFirmwareWifi(configured,{...wifi,ssid:'My-Car'});
    assert.equal(planText(changed.entry.motionPlan),planText(plan));
    assert.deepEqual(configured.files.slice(0,4),original.files.slice(0,4));
    let files;
    const runner=new BrowserFlasher({requestPort:async()=>({}),openLoader:async()=>({
      transport:{disconnect:async()=>{}},loader:{chip:{CHIP_NAME:firmware.chip},main:async()=>{},detectFlashSize:async()=>'8MB',writeFlash:async opt=>files=opt.fileArray,after:async()=>{}}
    })});
    await runner.connect(configured);
    await assert.rejects(runner.flash(changed),/重新载入/);
    // Reordering steps changes the packet even with identical duration, Wi-Fi and board.
    const reordered=[plan[2],plan[1],plan[0],plan[3]];
    const updated=await configureFirmwareWifi(original,wifi,reordered);
    await assert.rejects(runner.flash(updated),/重新载入/);
    assert.equal(files,undefined);
    await runner.disconnect();
    await runner.connect(updated);
    await runner.flash(updated);
    const sector=files.at(-1).data;
    assert.deepEqual(decodeWifiConfig(sector),wifi);
    assert.deepEqual(decodeMotionProgram(sector.subarray(MOTION_OFFSET,MOTION_OFFSET+160)),reordered);
    assert.deepEqual(configured.entry.motionPlan,plan);
  }
});
