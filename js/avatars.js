// Procedural cyclist and sculler with live pedalling / rowing IK
import * as THREE from 'three';
import { clamp, lerp, ease } from './util.js';
import { ASSETS, part, paintPart } from './assets.js';

const Y = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

function mat(color, rough = 0.6, metal = 0, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }); }
function paint(color, finish = 'Gloss') {
  return new THREE.MeshPhysicalMaterial({ color, roughness: finish === 'Matte' ? 0.55 : finish === 'Metallic' ? 0.28 : 0.22, metalness: finish === 'Metallic' ? 0.65 : 0.05, clearcoat: finish === 'Matte' ? 0 : 1, clearcoatRoughness: 0.08 });
}
function fabric(color) { return new THREE.MeshPhysicalMaterial({ color, roughness: 0.75, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3) }); }

function patternTex(base, pattern) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const col = new THREE.Color(base); const dark = col.clone().multiplyScalar(0.35), light = col.clone().lerp(new THREE.Color(1, 1, 1), 0.75);
  g.fillStyle = '#' + col.getHexString(); g.fillRect(0, 0, 256, 256);
  const acc = col.getHSL({}).l > 0.6 ? '#' + dark.getHexString() : '#' + light.getHexString();
  g.fillStyle = acc;
  if (pattern === 'Hoops') for (let y = 0; y < 256; y += 64) g.fillRect(0, y, 256, 22);
  if (pattern === 'Sash') { g.save(); g.translate(128, 128); g.rotate(0.7); g.fillRect(-300, -24, 600, 48); g.restore(); }
  if (pattern === 'Panels') { g.fillRect(0, 0, 70, 256); g.fillRect(186, 0, 70, 256); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function tube(a, b, r, m, seg = 10) {
  const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r, r, len, seg, 1);
  const me = new THREE.Mesh(g, m); me.position.copy(a).add(b).multiplyScalar(0.5);
  me.quaternion.setFromUnitVectors(Y, tmpV.copy(b).sub(a).normalize()); me.castShadow = true; return me;
}
function limb(r0, r1, len, m) {
  const g = new THREE.CapsuleGeometry((r0 + r1) / 2, Math.max(0.01, len - (r0 + r1)), 6, 12);
  // taper: scale vertices by y
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / len + 0.5; const s = lerp(r1, r0, clamp(y, 0, 1)) / ((r0 + r1) / 2); p.setX(i, p.getX(i) * s); p.setZ(i, p.getZ(i) * s); }
  g.computeVertexNormals();
  const me = new THREE.Mesh(g, m); me.castShadow = true; me.userData.len = len; return me;
}
function placeLimb(me, a, b) { me.position.copy(a).add(b).multiplyScalar(0.5); me.quaternion.setFromUnitVectors(Y, tmpV.copy(a).sub(b).normalize()); }

// two-bone IK. pole = preferred bend direction
function ik(a, target, l1, l2, pole, outMid) {
  const d = tmpV.copy(target).sub(a); let dist = d.length(); const dir = d.clone().normalize();
  dist = clamp(dist, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.002);
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  outMid.copy(a).addScaledVector(dir, x).addScaledVector(p, h);
  return a.clone().addScaledVector(dir, dist);
}

function head(skinM, helmetM, opts = {}) {
  const g = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 18), skinM); skull.scale.set(1, 1.12, 0.92); skull.castShadow = true; g.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 8), skinM); nose.rotation.z = -Math.PI / 2; nose.position.set(0.1, -0.01, 0); g.add(nose);
  if (helmetM) {
    const hel = new THREE.Mesh(new THREE.SphereGeometry(0.135, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetM); hel.scale.set(1.3, 0.95, 0.95); hel.position.set(-0.025, 0.02, 0); hel.castShadow = true; g.add(hel);
    for (let i = -2; i <= 2; i++) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.012), mat(0x151515, 0.8)); v.position.set(-0.02, 0.13, i * 0.04); v.rotation.y = 0; g.add(v); }
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 8, -0.9, 1.8, Math.PI * 0.42, Math.PI * 0.16), new THREE.MeshPhysicalMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.05, clearcoat: 1, iridescence: 1 })); glass.scale.set(1.02, 1, 1.02); glass.position.set(0.006, 0, 0); g.add(glass);
  } else {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), opts.capM || mat(0x222222, 0.8)); cap.scale.set(1.02, 1.1, 0.95); g.add(cap);
  }
  return g;
}

// ===================== CYCLIST =====================
function legacyCyclist(cu, ghost = false) {
  const root = new THREE.Group(), bike = new THREE.Group(); root.add(bike);
  const frameM = paint(cu.frame, cu.finish), black = mat(0x111111, 0.5, 0.2), alu = mat(0xb8bcc2, 0.3, 0.9), rubber = mat(0x161616, 0.9);
  const tapeM = mat(cu.tape, 0.7), skin = mat(cu.skin, 0.55), shortsM = fabric(cu.shorts), shoeM = mat(0xf0f0f0, 0.4);
  const jerseyM = fabric('#ffffff'); jerseyM.map = patternTex(cu.jersey, cu.pattern);
  const helmetM = paint(cu.helmet, 'Gloss');
  const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  const R = 0.34, rearA = V(-0.41, R), frontA = V(0.59, R), bb = V(0, 0.27), seatTop = V(-0.2, 0.93), headTop = V(0.46, 0.86), headBot = V(0.5, 0.74);
  // frame
  [[bb, seatTop, 0.017], [bb, headBot, 0.022], [seatTop.clone().add(V(0.04, -0.05)), headTop, 0.016], [headTop, headBot, 0.022]].forEach(([a, b, r]) => bike.add(tube(a, b, r, frameM)));
  for (const s of [-0.06, 0.06]) { bike.add(tube(V(rearA.x, rearA.y, s), V(bb.x, bb.y, s * 0.6), 0.009, frameM)); bike.add(tube(V(rearA.x, rearA.y, s), V(seatTop.x + 0.03, seatTop.y - 0.1, s * 0.3), 0.008, frameM)); bike.add(tube(V(headBot.x, headBot.y, s * 0.8), V(frontA.x, frontA.y, s), 0.011, frameM)); }
  bike.add(tube(V(-0.2, 0.93), V(-0.21, 0.99), 0.012, black));
  const saddle = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 8), black); saddle.scale.set(1.35, 0.18, 0.5); saddle.position.set(-0.2, 1.0, 0); saddle.castShadow = true; bike.add(saddle);
  bike.add(tube(headTop, V(0.55, 0.9), 0.014, black));
  // drop bars
  const bar = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 20, Math.PI * 1.1), tapeM);
  for (const s of [-0.21, 0.21]) { const b = bar.clone(); b.position.set(0.6, 0.83, s); b.rotation.set(0, 0, -Math.PI / 2); bike.add(b); }
  bike.add(tube(V(0.55, 0.9, -0.21), V(0.55, 0.9, 0.21), 0.013, tapeM));
  // wheels
  const deep = cu.wheels !== 'Shallow alloy';
  const mkWheel = (disc) => {
    const w = new THREE.Group();
    w.add(new THREE.Mesh(new THREE.TorusGeometry(R - 0.012, 0.014, 10, 48), rubber));
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.022, R - 0.022, 0.022, 48, 1, true), deep ? black : alu); rim.rotation.x = Math.PI / 2; w.add(rim);
    if (deep) { const inner = new THREE.Mesh(new THREE.RingGeometry(R - 0.08, R - 0.022, 48), black); inner.material = black.clone(); inner.material.side = THREE.DoubleSide; w.add(inner); }
    if (disc) { const d = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.02, R - 0.02, 0.03, 48), mat(0x1c1c1c, 0.35, 0.3)); d.rotation.x = Math.PI / 2; w.add(d); }
    else { const sp = []; for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, s = i % 2 ? 0.02 : -0.02; sp.push(0, 0, s, Math.cos(a) * (R - 0.03), Math.sin(a) * (R - 0.03), 0); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); w.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x999999 }))); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 12), alu); hub.rotation.x = Math.PI / 2; w.add(hub);
    w.traverse(o => o.isMesh && (o.castShadow = true)); return w;
  };
  const wr = mkWheel(cu.wheels === 'Disc rear'), wf = mkWheel(false); wr.position.copy(rearA); wf.position.copy(frontA); bike.add(wr, wf);
  // drivetrain
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.006, 40), alu); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.27, 0.07); bike.add(ring);
  const cog = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 24), alu); cog.rotation.x = Math.PI / 2; cog.position.set(rearA.x, R, 0.06); bike.add(cog);
  const chainG = new THREE.BufferGeometry().setFromPoints([V(0, 0.375, 0.07), V(rearA.x, R + 0.05, 0.06), V(rearA.x, R - 0.05, 0.06), V(0, 0.165, 0.07)]);
  bike.add(new THREE.Line(chainG, new THREE.LineBasicMaterial({ color: 0x555555 })));
  const crank = new THREE.Group(); crank.position.copy(bb); bike.add(crank);
  const armR = tube(V(0, 0, 0.09), V(0.17, 0, 0.09), 0.011, alu), armL = tube(V(0, 0, -0.09), V(-0.17, 0, -0.09), 0.011, alu); crank.add(armR, armL);

  // rider
  const rider = new THREE.Group(); root.add(rider);
  const hip = V(-0.17, 1.03), sh = V(0.3, 1.36);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.36, 8, 16), jerseyM); torso.scale.set(1, 1, 1.25); torso.castShadow = true;
  rider.add(torso);
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), shortsM); pelvis.scale.set(1.05, 0.8, 1.15); pelvis.position.copy(hip); pelvis.castShadow = true; rider.add(pelvis);
  const hd = head(skin, helmetM); rider.add(hd);
  const neck = limb(0.05, 0.05, 0.12, skin); rider.add(neck);
  const legs = [-1, 1].map(s => ({ s, th: limb(0.085, 0.06, 0.45, shortsM), sn: limb(0.055, 0.04, 0.43, skin), ft: new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.09), shoeM), mid: V(0, 0, 0) }));
  legs.forEach(l => { rider.add(l.th, l.sn, l.ft); l.ft.castShadow = true; });
  const arms = [-1, 1].map(s => ({ s, up: limb(0.055, 0.045, 0.3, jerseyM), fo: limb(0.042, 0.035, 0.29, skin), mid: V(0, 0, 0) }));
  arms.forEach(a => rider.add(a.up, a.fo));
  if (ghost) root.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; o.castShadow = false; } });

  let crankA = 0, wheelA = 0, t = 0;
  function update(dt, cadence, power, speed, grade) {
    t += dt; crankA -= cadence / 60 * Math.PI * 2 * dt; wheelA -= speed / R * dt;
    crank.rotation.z = crankA; wr.rotation.z = wheelA; wf.rotation.z = wheelA; ring.rotation.y = 0;
    const effort = clamp(power / 400, 0, 1), rock = Math.sin(crankA) * 0.02 * (0.3 + effort);
    const lean = clamp(grade * 1.5, -0.08, 0.15);
    const hp = hip.clone().add(V(lean * 0.3, 0, 0)), sp = sh.clone().add(V(lean * 0.5 - effort * 0.03, -effort * 0.04 + lean * 0.1, rock));
    placeLimb(torso, hp.clone().add(V(0.04, 0.02)), sp.clone().add(V(-0.03, -0.04))); torso.position.copy(hp).lerp(sp, 0.5);
    const hpos = sp.clone().add(V(0.13, 0.13, 0)); hd.position.copy(hpos); hd.rotation.z = -0.35 + lean; placeLimb(neck, sp.clone().add(V(0.03, 0.02)), hpos.clone().add(V(-0.04, -0.06)));
    pelvis.position.copy(hp);
    for (const l of legs) {
      const a = crankA + (l.s > 0 ? 0 : Math.PI);
      const pedal = V(bb.x + Math.cos(a) * 0.17, bb.y + Math.sin(a) * 0.17, 0.12 * l.s);
      const h = hp.clone().add(V(0, -0.04, 0.1 * l.s));
      const ankle = pedal.clone().add(V(-0.04, 0.06, 0));
      const end = ik(h, ankle, 0.45, 0.43, V(1, 0.4, 0.15 * l.s).normalize(), l.mid);
      placeLimb(l.th, h, l.mid); placeLimb(l.sn, l.mid, end);
      l.ft.position.copy(pedal).add(V(0.02, 0.03, 0)); l.ft.rotation.z = Math.sin(a) * 0.15 - 0.1;
    }
    for (const a of arms) {
      const s0 = sp.clone().add(V(-0.02, 0.02, 0.19 * a.s)), hand = V(0.63, 0.88, 0.21 * a.s);
      const end = ik(s0, hand, 0.3, 0.29, V(-0.3, -0.6, 0.6 * a.s).normalize(), a.mid);
      placeLimb(a.up, s0, a.mid); placeLimb(a.fo, a.mid, end);
    }
    rider.position.x = -rock * 0.4;
  }
  update(0, 0, 0, 0, 0);
  return { group: root, update, kind: 'bike' };
}

// ===================== ROWER (single scull) =====================
function legacyRower(cu, ghost = false) {
  const root = new THREE.Group(), boat = new THREE.Group(); root.add(boat);
  const hullM = paint(cu.hull, 'Gloss'), deckM = paint(cu.deck, 'Gloss'), alu = mat(0xc0c4c8, 0.3, 0.9), black = mat(0x151515, 0.5);
  const bladeM = paint(cu.blade, 'Gloss'), shaftM = mat(0x1a1a1a, 0.35, 0.3), skin = mat(cu.skin, 0.55);
  const suitM = fabric('#ffffff'); suitM.map = patternTex(cu.jersey, cu.pattern);
  const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  // hull: lathe-like elongated shape
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), hullM);
  hull.scale.set(4.1, 0.17, 0.2); hull.position.y = 0.06; hull.castShadow = true; boat.add(hull);
  const deck = new THREE.Mesh(new THREE.CircleGeometry(1, 48), deckM); deck.rotation.x = -Math.PI / 2; deck.scale.set(4.1, 0.2, 1); deck.position.y = 0.061; boat.add(deck);
  const cock = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.3), mat(0xd9cfb5, 0.7)); cock.position.set(-0.2, 0.08, 0); boat.add(cock);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.005), black); fin.position.set(-2.5, -0.13, 0); boat.add(fin);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), mat(0xffffff, 0.4)); ball.position.set(4.08, 0.07, 0); boat.add(ball);
  const pinX = -0.15, pinY = 0.36, pinZ = 0.8;
  for (const s of [-1, 1]) { boat.add(tube(V(0.05, 0.12, 0.13 * s), V(pinX, pinY, pinZ * s), 0.012, alu)); boat.add(tube(V(-0.45, 0.12, 0.13 * s), V(pinX, pinY, pinZ * s), 0.012, alu)); }
  const footplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.3), black); footplate.position.set(-0.8, 0.22, 0); footplate.rotation.z = 0.7; boat.add(footplate);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.26), black); boat.add(seat);
  // oars
  const oars = [-1, 1].map(s => {
    const g = new THREE.Group(); const shaft = tube(V(-0.88, 0, 0), V(2.0, 0, 0), 0.018, shaftM); g.add(shaft);
    const grip = tube(V(-0.88, 0, 0), V(-0.7, 0, 0), 0.022, mat(0x3a5a8a, 0.9)); g.add(grip);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.21, 0.012), bladeM); blade.position.set(1.78, 0, 0); blade.castShadow = true; g.add(blade);
    if (cu.bladeStyle !== 'Plain') { const tip = new THREE.Mesh(new THREE.BoxGeometry(cu.bladeStyle === 'Tipped' ? 0.08 : 0.06, 0.212, 0.014), mat(0xffffff, 0.4)); tip.position.set(cu.bladeStyle === 'Tipped' ? 1.98 : 1.78, 0, 0); g.add(tip); }
    const pivot = new THREE.Group(); pivot.position.set(pinX, pinY, pinZ * s); pivot.add(g); boat.add(pivot);
    return { s, pivot, g, blade };
  });
  // rower
  const rider = new THREE.Group(); boat.add(rider);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 8, 16), suitM); torso.scale.set(1, 1, 1.25); torso.castShadow = true; rider.add(torso);
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), suitM); pelvis.scale.set(1.05, 0.8, 1.15); rider.add(pelvis);
  const hd = head(skin, null, { capM: mat(cu.jersey, 0.8) }); rider.add(hd);
  const legs = [-1, 1].map(s => ({ s, th: limb(0.085, 0.06, 0.45, suitM), sn: limb(0.055, 0.04, 0.45, skin), mid: V(0, 0, 0) }));
  legs.forEach(l => rider.add(l.th, l.sn));
  const arms = [-1, 1].map(s => ({ s, up: limb(0.055, 0.045, 0.3, suitM), fo: limb(0.042, 0.035, 0.29, skin), mid: V(0, 0, 0) }));
  arms.forEach(a => rider.add(a.up, a.fo));
  if (ghost) root.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; o.castShadow = false; } });

  let ph = 0, t = 0;
  const DEG = Math.PI / 180;
  function update(dt, spm, power, speed, wave) {
    t += dt; ph = (ph + dt * spm / 60) % 1;
    const drive = ph < 0.36, u = drive ? ph / 0.36 : (ph - 0.36) / 0.64;
    const alpha = drive ? lerp(56, -36, ease(u)) : lerp(-36, 56, ease(u));
    const seatT = drive ? ease(clamp(u / 0.65, 0, 1)) : 1 - ease(clamp((u - 0.25) / 0.75, 0, 1));
    const leanD = drive ? lerp(24, -22, ease(clamp((u - 0.3) / 0.7, 0, 1))) : lerp(-22, 24, ease(clamp(u / 0.45, 0, 1)));
    const blY = drive ? -0.06 : (u < 0.1 || u > 0.92 ? 0.05 : 0.22);
    const feather = drive ? 0 : (u < 0.12 ? u / 0.12 : u > 0.85 ? (1 - u) / 0.15 : 1);
    const handles = [];
    for (const o of oars) {
      const a = alpha * DEG; o.pivot.rotation.set(0, 0, 0);
      const dir = V(Math.sin(a), 0, Math.cos(a) * o.s);
      // vertical tilt so that blade sits at blY
      const tilt = Math.atan2(pinY - blY, 1.78);
      o.pivot.rotation.order = 'YZX'; o.pivot.rotation.y = Math.atan2(-dir.z, dir.x); o.pivot.rotation.z = -tilt;
      o.blade.rotation.x = feather * Math.PI / 2 * o.s;
      const hx = pinX - Math.sin(a) * 0.82, hz = (pinZ - Math.cos(a) * 0.82) * o.s, hy = pinY + Math.sin(tilt) * 0.82;
      handles.push(V(hx, hy, hz));
    }
    const sx = lerp(-0.42, 0.12, seatT); seat.position.set(sx, 0.16, 0);
    const hp = V(sx, 0.31, 0), L = DEG * leanD, sp = hp.clone().add(V(-Math.sin(L) * 0.56, Math.cos(L) * 0.56, 0));
    placeLimb(torso, hp.clone().add(V(0, 0.05)), sp.clone().add(V(0, -0.05))); torso.position.copy(hp).lerp(sp, 0.5); pelvis.position.copy(hp);
    hd.position.copy(sp).add(V(-Math.sin(L) * 0.16 - 0.02, 0.15, 0)); hd.rotation.y = Math.PI; hd.rotation.z = -0.1;
    for (const l of legs) { const h = hp.clone().add(V(0, -0.03, 0.1 * l.s)), foot = V(-0.8, 0.26, 0.11 * l.s); const end = ik(h, foot, 0.45, 0.45, V(0, 1, 0.12 * l.s).normalize(), l.mid); placeLimb(l.th, h, l.mid); placeLimb(l.sn, l.mid, end); }
    for (const a of arms) { const s0 = sp.clone().add(V(0, -0.02, 0.19 * a.s)); const hand = handles[a.s > 0 ? 1 : 0]; const end = ik(s0, hand, 0.3, 0.29, V(0.3, -0.5, 0.8 * a.s).normalize(), a.mid); placeLimb(a.up, s0, a.mid); placeLimb(a.fo, a.mid, end); }
    // boat motion: surge, pitch and wave roll
    const w = wave || 0;
    boat.position.y = Math.sin(t * 1.7) * 0.04 * w - 0.02;
    boat.rotation.x = Math.sin(t * 1.3 + 1) * 0.05 * w + Math.sin(t * 0.7) * 0.01;
    boat.rotation.z = Math.sin(t * 1.1) * 0.03 * w + (drive ? 0.004 : -0.004);
    boat.position.x = (drive ? -0.04 : 0.04) * Math.sin(u * Math.PI);
  }
  update(0, 0, 0, 0, 0);
  return { group: root, update, kind: 'row' };
}

// ===================== Blender-modelled riders =====================
function ghostify(root) { root.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; } o.castShadow = false; } }); }
function kitPaint(cu) {
  const jer = patternTex(cu.jersey, cu.pattern);
  return {
    Jersey: m => { m.color.set(0xffffff); m.map = jer; m.needsUpdate = true; }, Skin: cu.skin, Shorts: cu.shorts, Helmet: cu.helmet, Cap: cu.jersey,
    Paint: m => { m.color.set(cu.frame); m.roughness = cu.finish === 'Matte' ? 0.55 : cu.finish === 'Metallic' ? 0.28 : 0.2; m.metalness = cu.finish === 'Metallic' ? 0.7 : 0.05; },
    Tape: cu.tape, Hull: cu.hull, Deck: cu.deck, Blade: cu.blade,
  };
}
function body(cu, rowing) {
  const P = kitPaint(cu), g = {};
  for (const n of ['torso', 'pelvis', 'neck', 'head']) { g[n] = part(n); paintPart(g[n], P); }
  g.head = new THREE.Group().add(g.head);
  if (rowing) { const c = part('cap'); paintPart(c, P); g.head.add(c); }
  else { const h = part('helmet'), gl = part('glasses'); paintPart(h, P); g.head.add(h, gl); }
  const L = n => { const p = part(n); paintPart(p, P); return p; };
  g.legs = [-1, 1].map(s => ({ s, th: L('thigh'), sn: L('shin'), ft: rowing ? null : L('shoe'), mid: new THREE.Vector3() }));
  g.arms = [-1, 1].map(s => ({ s, up: L('upperarm'), fo: L('forearm'), mid: new THREE.Vector3() }));
  if (rowing) for (const l of g.legs) l.sn.scale.y = 1.04;
  return g;
}
const AY = new THREE.Vector3(0, 1, 0), tv = new THREE.Vector3();
function place(o, a, b) { o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(AY, tv.copy(a).sub(b).normalize()); }

export function makeCyclist(cu, ghost = false) {
  if (!ASSETS.ok) return legacyCyclist(cu, ghost);
  const root = new THREE.Group(), bike = new THREE.Group(), rider = new THREE.Group(); root.add(bike, rider);
  const P = kitPaint(cu);
  const frame = part('bike_frame'); paintPart(frame, P); bike.add(frame);
  const R = 0.34, V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  const wr = part(cu.wheels === 'Disc rear' ? 'wheel_disc' : cu.wheels === 'Deep carbon' ? 'wheel_deep' : 'wheel_shallow');
  const wf = part(cu.wheels === 'Shallow alloy' ? 'wheel_shallow' : 'wheel_deep');
  wr.position.set(-0.41, R, 0); wf.position.set(0.59, R, 0); bike.add(wr, wf);
  const crank = part('crank'); crank.position.set(0, 0.27, 0); bike.add(crank);
  const g = body(cu, false);
  rider.add(g.torso, g.pelvis, g.neck, g.head); for (const l of g.legs) rider.add(l.th, l.sn, l.ft); for (const a of g.arms) rider.add(a.up, a.fo);
  if (ghost) ghostify(root);
  const hip = V(-0.18, 1.04), sh = V(0.3, 1.36);
  let crankA = 0, wheelA = 0;
  function update(dt, cadence, power, speed, grade) {
    crankA -= cadence / 60 * Math.PI * 2 * dt; wheelA -= speed / R * dt;
    crank.rotation.z = crankA; wr.rotation.z = wheelA; wf.rotation.z = wheelA;
    const effort = clamp(power / 400, 0, 1), rock = Math.sin(crankA) * 0.018 * (0.3 + effort), lean = clamp(grade * 1.5, -0.08, 0.15);
    const hp = hip.clone().add(V(lean * 0.3, 0, 0)), sp = sh.clone().add(V(lean * 0.5 - effort * 0.03, -effort * 0.04 + lean * 0.1, rock));
    place(g.torso, sp, hp); g.torso.position.copy(hp).lerp(sp, 0.5);
    g.pelvis.position.copy(hp); g.pelvis.rotation.z = -0.5;
    const hpos = sp.clone().add(V(0.12, 0.15, 0)); g.head.position.copy(hpos); g.head.rotation.set(0, 0, -0.3 + lean);
    place(g.neck, hpos.clone().add(V(-0.04, -0.06)), sp.clone().add(V(0.02, 0.02)));
    for (const l of g.legs) {
      const a = crankA + (l.s > 0 ? 0 : Math.PI), pedal = V(Math.cos(a) * 0.17, 0.27 + Math.sin(a) * 0.17, 0.125 * l.s);
      const h = hp.clone().add(V(0, -0.04, 0.1 * l.s)), ankle = pedal.clone().add(V(-0.04, 0.07, 0));
      const end = ik(h, ankle, 0.45, 0.43, V(1, 0.4, 0.12 * l.s).normalize(), l.mid);
      place(l.th, h, l.mid); place(l.sn, l.mid, end);
      l.ft.position.copy(pedal).add(V(0.0, 0.0, 0)); l.ft.rotation.set(0, 0, Math.sin(a) * 0.15 - 0.1);
    }
    for (const a of g.arms) {
      const s0 = sp.clone().add(V(-0.02, 0.0, 0.18 * a.s)), hand = V(0.66, 0.88, 0.2 * a.s);
      const end = ik(s0, hand, 0.3, 0.29, V(-0.3, -0.6, 0.6 * a.s).normalize(), a.mid);
      place(a.up, s0, a.mid); place(a.fo, a.mid, end);
    }
    rider.position.x = -rock * 0.4;
  }
  update(0, 0, 0, 0, 0);
  return { group: root, update, kind: 'bike' };
}

export function makeRower(cu, ghost = false) {
  if (!ASSETS.ok) return legacyRower(cu, ghost);
  const root = new THREE.Group(), boat = new THREE.Group(), rider = new THREE.Group(); root.add(boat); boat.add(rider);
  const P = kitPaint(cu);
  const hull = part('scull'); paintPart(hull, P); boat.add(hull);
  const seat = part('scull_seat'); boat.add(seat);
  const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  const pinX = -0.15, pinY = 0.37, pinZ = 0.8;
  const oars = [-1, 1].map(s => {
    const pivot = new THREE.Group(); pivot.position.set(pinX, pinY, pinZ * s); boat.add(pivot);
    const shaft = part('oar_shaft'), blade = part('oar_blade'); paintPart(blade, P); blade.scale.z = s; pivot.add(shaft, blade);
    return { s, pivot, blade };
  });
  const g = body(cu, true);
  rider.add(g.torso, g.pelvis, g.neck, g.head); for (const l of g.legs) rider.add(l.th, l.sn); for (const a of g.arms) rider.add(a.up, a.fo);
  if (ghost) ghostify(root);
  let ph = 0, t = 0; const DEG = Math.PI / 180;
  function update(dt, spm, power, speed, wave) {
    t += dt; ph = (ph + dt * spm / 60) % 1;
    const drive = ph < 0.36, u = drive ? ph / 0.36 : (ph - 0.36) / 0.64;
    const alpha = drive ? lerp(56, -36, ease(u)) : lerp(-36, 56, ease(u));
    const seatT = drive ? ease(clamp(u / 0.65, 0, 1)) : 1 - ease(clamp((u - 0.25) / 0.75, 0, 1));
    const leanD = drive ? lerp(24, -22, ease(clamp((u - 0.3) / 0.7, 0, 1))) : lerp(-22, 24, ease(clamp(u / 0.45, 0, 1)));
    const blY = drive ? -0.06 : (u < 0.1 || u > 0.92 ? 0.05 : 0.22);
    const feather = drive ? 0 : (u < 0.12 ? u / 0.12 : u > 0.85 ? (1 - u) / 0.15 : 1);
    const handles = [];
    for (const o of oars) {
      const a = alpha * DEG, tilt = Math.atan2(pinY - blY, 1.78);
      o.pivot.rotation.order = 'YZX'; o.pivot.rotation.y = Math.atan2(-Math.cos(a) * o.s, Math.sin(a)); o.pivot.rotation.z = -tilt; o.pivot.rotation.x = 0;
      o.blade.rotation.x = feather * Math.PI / 2 * o.s;
      handles.push(V(pinX - Math.sin(a) * 0.82, pinY + Math.sin(tilt) * 0.82, (pinZ - Math.cos(a) * 0.82) * o.s));
    }
    const sx = lerp(-0.42, 0.12, seatT); seat.position.set(sx, 0.15, 0);
    const hp = V(sx, 0.31, 0), L = DEG * leanD, sp = hp.clone().add(V(-Math.sin(L) * 0.56, Math.cos(L) * 0.56, 0));
    place(g.torso, sp, hp); g.torso.position.copy(hp).lerp(sp, 0.5); g.pelvis.position.copy(hp);
    const hpos = sp.clone().add(V(-Math.sin(L) * 0.16 - 0.02, 0.15, 0)); g.head.position.copy(hpos); g.head.rotation.set(0, Math.PI, -0.1);
    place(g.neck, hpos.clone().add(V(0.02, -0.06)), sp);
    for (const l of g.legs) { const h = hp.clone().add(V(0, -0.03, 0.1 * l.s)), foot = V(-0.8, 0.27, 0.08 * l.s); const end = ik(h, foot, 0.45, 0.45, V(0, 1, 0.12 * l.s).normalize(), l.mid); place(l.th, h, l.mid); place(l.sn, l.mid, end); }
    for (const a of g.arms) { const s0 = sp.clone().add(V(0, -0.02, 0.18 * a.s)), hand = handles[a.s > 0 ? 1 : 0]; const end = ik(s0, hand, 0.3, 0.29, V(0.3, -0.5, 0.8 * a.s).normalize(), a.mid); place(a.up, s0, a.mid); place(a.fo, a.mid, end); }
    const w = wave || 0;
    boat.position.y = Math.sin(t * 1.7) * 0.04 * w - 0.01;
    boat.rotation.x = Math.sin(t * 1.3 + 1) * 0.05 * w + Math.sin(t * 0.7) * 0.01;
    boat.rotation.z = Math.sin(t * 1.1) * 0.03 * w + (drive ? 0.004 : -0.004);
    boat.position.x = (drive ? -0.04 : 0.04) * Math.sin(u * Math.PI);
  }
  update(0, 0, 0, 0, 0);
  return { group: root, update, kind: 'row' };
}
