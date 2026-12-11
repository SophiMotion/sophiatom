import test from 'node:test';
import assert from 'node:assert/strict';
import {CarModel} from '../web/model.js';

// Exercise the real wheel mesh without needing a browser or a WebGL context.
function meshes(spin=[0,0]) {
 const model=Object.create(CarModel.prototype),wheels=[];
 Object.assign(model,{color:'#326ed0',spin,polygons:[],transform:point=>point});
 model.wheel=function(...args){
  const start=this.polygons.length;
  CarModel.prototype.wheel.apply(this,args);
  const points=this.polygons.slice(start).flatMap(face=>face.p);
  const bounds=[0,1,2].map(axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))]);
  wheels.push({points,bounds,center:bounds.map(([min,max])=>(min+max)/2)});
 };
 model.drawCar();return wheels;
}

test('the car has separate front and rear wheel meshes on both sides',()=>{
 const wheels=meshes();assert.equal(wheels.length,4,'four road wheels, not a two-wheel car');
 for(const side of [-1,1]){
  const pair=wheels.filter(w=>Math.sign(w.center[0])===side).sort((a,b)=>a.center[2]-b.center[2]);
  assert.equal(pair.length,2);
  assert.ok(pair[0].center[2]<-.5&&pair[1].center[2]>.5,'one axle at each end');
  assert.ok(pair[0].bounds[2][1]<pair[1].bounds[2][0],'tires cannot intersect');
 }
});

test('both wheels on a side animate together and the other side stays independent',()=>{
 const stopped=meshes(),moving=meshes([.27,0]);
 assert.equal(stopped.length,4);
 for(let i=0;i<4;i++){
  if(stopped[i].center[0]<0)assert.notDeepEqual(moving[i].points,stopped[i].points);
  else assert.deepEqual(moving[i].points,stopped[i].points);
 }
});
