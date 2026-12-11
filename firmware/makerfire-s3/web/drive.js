export const MOTIONS = {
  forward:{throttle:100,steer:0,label:'前进'},back:{throttle:-100,steer:0,label:'后退'},
  left:{throttle:70,steer:-70,label:'左转'},right:{throttle:70,steer:70,label:'右转'},
  spinLeft:{throttle:0,steer:-100,label:'原地左旋'},spinRight:{throttle:0,steer:100,label:'原地右旋'}
};
export class Driver {
  constructor({onWheels=()=>{},onConnection=()=>{},onError=()=>{}}={}) {
    this.onWheels=onWheels;this.onConnection=onConnection;this.onError=onError;
    this.token=0;this.seq=0;this.epoch=0;this.motion=null;this.speed=45;
    this.inflight=false;this.timer=null;this.lastAck=0;this.online=false;
    this.clock=setInterval(()=>{if(this.motion&&Date.now()-this.lastAck>450)this.fail('连接中断，已停车');},100);
  }
  async api(path,values,keepalive=false) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),700);
    try{
      const response=await fetch('/api/'+path,{method:values?'POST':'GET',body:values?new URLSearchParams(values):undefined,cache:'no-store',signal:controller.signal,keepalive});
      const data=await response.json();
      if(!response.ok)throw new Error(response.status===409?'控制已失效或其他手机正在操作':data.error||'请求失败');
      return data;
    }finally{clearTimeout(timer);}
  }
  async status(){try{const s=await this.api('status');this.online=!!s.ready;this.onConnection(this.online,s.ready?'已连接':'舵机输出异常');if(!this.motion)this.onWheels(s.left,s.right);return s;}catch(e){this.online=false;this.onConnection(false,'未连接');if(this.motion)this.fail('连接中断，已停车');throw e;}}
  async start(name){
    if(!MOTIONS[name]||!this.online)return false;
    this.stop(false);
    const epoch=++this.epoch;
    try{
      const s=await this.api('session',{token:this.token});
      if(epoch!==this.epoch)return false;
      if(this.token!==s.token){this.token=s.token;this.seq=0;}
      this.motion=name;this.lastAck=Date.now();this.timer=setInterval(()=>this.send(),120);
      return await this.send();
    }catch(e){if(epoch===this.epoch)this.fail(e.message);return false;}
  }
  async send(){
    if(!this.motion)return false;
    if(this.inflight)return true; // heartbeat will send when the previous request finishes
    const epoch=this.epoch,m=MOTIONS[this.motion];this.inflight=true;
    try{
      const s=await this.api('control',{token:this.token,seq:++this.seq,throttle:m.throttle,steer:m.steer,speed:this.speed});
      if(epoch!==this.epoch)return false;
      this.lastAck=Date.now();this.onWheels(s.left,s.right);return true;
    }catch(e){if(epoch===this.epoch)this.fail(e.message);return false;}
    finally{this.inflight=false;}
  }
  stop(emergency=false){
    ++this.epoch;this.motion=null;clearInterval(this.timer);this.timer=null;this.onWheels(0,0);
    // A higher sequence makes a delayed movement request harmless.
    if(emergency){this.api('estop',{},true).catch(()=>{});this.token=0;this.seq=0;}
    else if(this.token)this.api('control',{token:this.token,seq:++this.seq,throttle:0,steer:0,speed:0},true).catch(()=>{});
  }
  fail(message){this.stop(false);this.token=0;this.seq=0;this.online=false;this.onConnection(false,'已停车');this.onError(message);}
  destroy(){this.stop();clearInterval(this.clock);}
}
