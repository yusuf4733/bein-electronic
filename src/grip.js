import * as T from "three/webgpu";
const vec=()=>new T.Vector3();
const up=new T.Vector3(0,1,0);

// Decode transformed vertices (including normalized meshopt attributes).
function vertices(root, visit){
  root.updateWorldMatrix(true,true);
  const v=vec();
  root.traverse(m=>{
    if(!m.isMesh)return;
    const attr=m.geometry.attributes.position;
    for(let i=0;i<attr.count;i++)visit(v.fromBufferAttribute(attr,i).applyMatrix4(m.matrixWorld));
  });
}

// Measure a tight Box3 in board-plane part axes, in metres. A world-space
// AABB would overestimate the jaw gap on an obliquely mounted package.
export function footprint(node){
  const q=node.getWorldQuaternion(new T.Quaternion());
  const x=new T.Vector3(1,0,0).applyQuaternion(q);
  x.y=0;
  if(x.lengthSq()<1e-8)x.set(1,0,0);
  x.normalize();
  const z=vec().crossVectors(x,up);
  const box=new T.Box3(),local=vec();
  vertices(node,p=>box.expandByPoint(local.set(p.dot(x),p.y,p.dot(z))));
  const c=box.getCenter(vec()), size=box.getSize(vec());
  const center=x.clone().multiplyScalar(c.x).addScaledVector(z,c.z).addScaledVector(up,c.y);
  const axis=(size.z<size.x?z:x).clone();
  if(axis.x<0)axis.negate();
  return {center,axis,width:Math.min(size.x,size.z),depth:Math.max(size.x,size.z),height:size.y};
}

export class Gripper {
  constructor(model){
    this.root=new T.Group();
    this.root.visible=false;
    const modern=!!model.getObjectByName("jaw_left");
    const left=model.getObjectByName(modern?"jaw_left":"Tweezers_Jaw_Left");
    const right=model.getObjectByName(modern?"jaw_right":"Tweezers_Jaw_Right");
    if(!left||!right)throw Error("Missing articulated jaws");
    // Legacy GLB extends along +X and closes on Z. Normalize both assets
    // into the same local frame, with +Y towards the hinge and X across tips.
    if(!modern){
      model.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(
        new T.Vector3(0,-1,0),new T.Vector3(0,0,-1),new T.Vector3(1,0,0)));
      model.position.y=.125;
    }
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    const mid=m=>new T.Box3().setFromObject(m,true).getCenter(vec());
    const sorted=[left,right].sort((a,b)=>mid(a).x-mid(b).x);
    const top=new T.Box3().setFromObject(model,true).max.y;
    this.arms=sorted.map((jaw,i)=>{
      const sign=i?1:-1;
      const b=new T.Box3().setFromObject(jaw,true);
      // Take the inward face of the distal 0.12 mm, never the handle.
      const tip=new T.Box3();
      vertices(jaw,p=>{if(p.y<=b.min.y+.00012)tip.expandByPoint(p)});
      const point=tip.getCenter(vec());
      point.x=sign<0?tip.max.x:tip.min.x;
      point.y=tip.min.y;
      const pivot=new T.Group();
      pivot.position.set(0,top*.93,point.z);
      this.root.add(pivot);
      pivot.attach(jaw);
      const touch=new T.Object3D();
      touch.position.copy(point);
      this.root.add(touch);
      jaw.attach(touch);
      return {pivot,sign,touch,jaw,tip:point.clone().sub(pivot.position),origin:pivot.position.clone()};
    });
  }
  pose(part,clearance,dy){
    const {center,axis,width,height}=part;
    this.root.visible=true;
    const side=vec().crossVectors(axis,up);
    // Keep the handle behind the contact patch.
    const tilt=side.z>0?-.24:.24;
    const basis=new T.Matrix4().makeBasis(axis,up,side);
    this.root.quaternion.setFromRotationMatrix(basis).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),tilt));
    this.root.position.copy(center);
    this.root.position.y+=dy-height*.15;
    for(const {pivot,sign,tip,origin} of this.arms){
      const half=(width+clearance)/2;
      const radius=Math.hypot(tip.x,tip.y);
      pivot.rotation.z=Math.asin(Math.min(.999,sign*half/radius))-Math.atan2(tip.x,-tip.y);
      const rotated=tip.clone().applyQuaternion(pivot.quaternion);
      pivot.position.copy(origin);
      pivot.position.x=sign*half-rotated.x;
      pivot.position.y=-rotated.y;
      pivot.position.z=-rotated.z;
    }
    this.root.updateMatrixWorld(true);
  }
  contacts(){return this.arms.map(a=>a.touch.getWorldPosition(vec()))}
}
