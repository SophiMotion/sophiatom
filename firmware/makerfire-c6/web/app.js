import {CarModel} from './model.js';
import {Driver,MOTIONS} from './drive.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const model=new CarModel($('#car'));
const connection=$('#connection'),hint=$('#hint'),motion=$('#motion');
let pressing=null,config=null,polling=false;
function neutral(){pressing=null;$$('[data-drive]').forEach(b=>b.classList.remove('active'));motion.textContent='停止';}
function error(message){neutral();hint.textContent=message;hint.classList.add('error');}
const driver=new Driver({onWheels:(l,r)=>{model.setWheels(l,r);if(!l&&!r&&!pressing)motion.textContent='停止';},onConnection:(online,text)=>{connection.className='connection '+(online?'online':'offline');connection.querySelector('span').textContent=text;},onError:error});
function stop(emergency=false){neutral();driver.stop(emergency);}
async function start(name,source){
  if(!driver.online){error('请连接 MakerFire-C6 Wi-Fi，再打开 192.168.4.1');return;}
  if(pressing)return;
  pressing={name,source};hint.textContent='按住行驶，松手即停';hint.classList.remove('error');
  const button=document.querySelector(`[data-drive="${name}"]`);button.classList.add('active');
  motion.textContent=MOTIONS[name].label;
  const active=pressing;
  if(!await driver.start(name)&&pressing===active)neutral();
}
for(const button of $$('[data-drive]')){
  button.addEventListener('contextmenu',e=>e.preventDefault());
  button.addEventListener('pointerdown',e=>{if(e.button!==0||pressing)return;e.preventDefault();button.setPointerCapture(e.pointerId);start(button.dataset.drive,e.pointerId);});
  const release=e=>{if(pressing?.source===e.pointerId)stop();};
  for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,release);
  button.addEventListener('pointermove',e=>{if(pressing?.source===e.pointerId){const r=button.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)stop();}});
}
$('#stop').addEventListener('pointerdown',e=>{e.preventDefault();stop(true);});
$('#stop').addEventListener('click',()=>stop(true));
for(const type of ['blur','pagehide'])window.addEventListener(type,()=>stop());
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
window.addEventListener('offline',()=>{stop();error('网络已断开，小车自动停车');});
const keys={ArrowUp:'forward',ArrowDown:'back',ArrowLeft:'left',ArrowRight:'right',a:'spinLeft',d:'spinRight'};
document.addEventListener('keydown',e=>{
  if($('#settings-dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(e.code==='Space'){e.preventDefault();stop(true);return;}
  const name=keys[e.key];if(name){e.preventDefault();if(!e.repeat)start(name,e.code);}
});
document.addEventListener('keyup',e=>{if(pressing?.source===e.code){e.preventDefault();stop();}});
function speed(){const v=Number($('#speed').value);driver.speed=v;$('#speed-value').textContent=v+'%';$('#speed').style.setProperty('--progress',((v-15)/85*100)+'%');}
$('#speed').addEventListener('input',speed);speed();
function color(value){model.setColor(value);$('#custom-color').value=value;$$('.swatch').forEach(b=>{const active=b.dataset.color.toLowerCase()===value.toLowerCase();b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});try{localStorage.setItem('makerfire-color',value);}catch{}}
$$('.swatch').forEach(b=>b.addEventListener('click',()=>color(b.dataset.color)));
$('#custom-color').addEventListener('input',e=>color(e.target.value));
try{const saved=localStorage.getItem('makerfire-color');if(/^#[\da-f]{6}$/i.test(saved))color(saved);}catch{}
$('#reset-view').addEventListener('click',()=>model.reset());
async function poll(){
  if(polling||driver.motion||document.hidden)return;polling=true;
  try{const s=await driver.status();config=s.config;if(!pressing&&hint.classList.contains('error')){hint.textContent='按住行驶，松手即停';hint.classList.remove('error');}}catch{}finally{polling=false;}
}
poll();setInterval(poll,1500);
const dialog=$('#settings-dialog'),form=$('#config-form');
$('#settings').addEventListener('click',async()=>{
  stop(false);$('#config-message').textContent='';
  try{const s=await driver.status();config=s.config;}catch{}
  if(config)for(const [key,value]of Object.entries(config)){const input=form.elements.namedItem(key);if(input){if(input.type==='checkbox')input.checked=value;else input.value=value;}}
  dialog.showModal();
});
$('#close-settings').addEventListener('click',()=>dialog.close());
dialog.addEventListener('cancel',()=>stop());
form.addEventListener('submit',async e=>{
  e.preventDefault();stop(true);const values=Object.fromEntries(new FormData(form));
  values.leftReverse=form.elements.leftReverse.checked?'1':'0';values.rightReverse=form.elements.rightReverse.checked?'1':'0';
  const button=form.querySelector('[type=submit]');button.disabled=true;
  try{config=await driver.api('config',values);$('#config-message').textContent='已保存，校准参数已应用';}
  catch(e){$('#config-message').textContent='保存失败：'+e.message;}
  finally{button.disabled=false;}
});
