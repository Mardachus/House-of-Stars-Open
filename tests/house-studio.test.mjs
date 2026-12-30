import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {parsePaintTags,parsePaint,colorOf,paintInstructions,MAX_OPS} from '../assets/house-paint.js';
import {parseSceneTags,parseScene,sceneInstructions,MAX_OBJECTS} from '../assets/house-scene.js';

test('paint: a few short lines become strokes, clamped to the canvas, and leave their words clean',()=>{
  const r=parsePaintTags('Here, for you.\n[[paint]]\nbg navy\ncolor gold size 8\nline 100,800 300,600 500,700\ncurve 0,0 500,500 2000,-40\ncircle 500,300 120 fill\ncolor #f2a7c3; dot 10,10\ntext 400,900 for you <3\nrect 1,2 30,40\nwobble 1,2\n[[/paint]]\nlove');
  assert.equal(r.text,'Here, for you.\n\nlove');
  assert.equal(r.paint.bg,'#1b2a4a');
  const ops=r.paint.ops;
  assert.deepEqual(ops.map(o=>o.t),['line','curve','circle','circle','text','rect']);
  assert.deepEqual(ops[1].pts.at(-1),[1000,0],'points stay on the canvas');
  assert.equal(ops[0].color,'#e6c97a');assert.equal(ops[0].size,8);assert.equal(ops[2].fill,true);
  assert.equal(ops[3].color,'#f2a7c3','colour carries to the next step');
  assert.equal(ops[4].words,'for you 3');
  assert.equal(colorOf('#abc'),'#aabbcc');assert.equal(colorOf('url(x)'),null);
  assert.equal(parsePaint(Array.from({length:600},()=>'dot 1,1').join('\n')).ops.length,MAX_OPS);
  assert.equal(parsePaintTags('no paint here').text,'no paint here');
  assert.ok(paintInstructions.length<900);
});

test('3D: a plain scene description, never code, with every number kept in range',()=>{
  const r=parseSceneTags('Look. [[scene]]\nsky #0b1020\nground #2a2a3a 20\nlight sun 5,10,5 #ffffff 1.2\nsphere 0,1,0 1 #e6c97a glow spin 0,30,0\nbox 2,0.5,0 1,1,1 #8ecae6 rot 0,45,0 metal\ncone 999,0,0 1,2 #fff bob 3\nscript alert(1)\ntorus 0,2,0 1,0.2 alpha 0.5\nstars 9000\ncamera 0,4,10\n[[/scene]]');
  assert.equal(r.text,'Look.');
  const sc=r.scene;
  assert.equal(sc.sky,'#0b1020');assert.deepEqual(sc.ground,{color:'#2a2a3a',size:20});assert.equal(sc.stars,2000);assert.deepEqual(sc.camera,[0,4,10]);
  assert.deepEqual(sc.objects.map(o=>o.shape),['sphere','box','cone','torus']);
  assert.equal(sc.objects[0].glow,true);assert.deepEqual(sc.objects[0].spin,[0,30,0]);
  assert.deepEqual(sc.objects[1].rot,[0,45,0]);assert.equal(sc.objects[1].metal,true);
  assert.equal(sc.objects[2].pos[0],50,'positions are clamped');assert.equal(sc.objects[2].color,'#ffffff');
  assert.equal(sc.objects[3].alpha,0.5);
  assert.deepEqual(sc.lights,[{kind:'sun',pos:[5,10,5],color:'#ffffff',intensity:1.2}]);
  assert.equal(parseScene(Array.from({length:300},()=>'box 0,0,0 1,1,1').join('\n')).objects.length,MAX_OBJECTS);
  assert.match(sceneInstructions,/\[\[scene\]\]/);
});

test('the Studio opens from one small button, saves to the gallery, and three.js is local and sandboxed',()=>{
  const chat=readFileSync(new URL('../assets/house-chat.js',import.meta.url),'utf8');
  assert.match(chat,/node\(near,'button','🖌 Studio',\(\)=>\{s\.studioOn=true;studio\.open\(\);\}\);/);
  assert.match(chat,/studio\.reset\(\);studioBook=null;s\.studioOn=false;/,'locking clears the Studio');
  const studio=readFileSync(new URL('../assets/house-studio.js',import.meta.url),'utf8');
  assert.doesNotMatch(studio,/\beval\(|new Function|innerHTML/);
  assert.match(studio,/import\('\.\/vendor\/three\/three\.module\.min\.js'\)/);
  const orbit=readFileSync(new URL('../assets/vendor/three/OrbitControls.js',import.meta.url),'utf8');
  assert.match(orbit,/from '\.\/three\.module\.min\.js';/);
  assert.ok(statSync(new URL('../assets/vendor/three/three.module.min.js',import.meta.url)).size>500000);
  const scene=readFileSync(new URL('../assets/house-scene.js',import.meta.url),'utf8');
  assert.doesNotMatch(scene,/\beval\(|new Function|innerHTML|fetch\(/);
});
