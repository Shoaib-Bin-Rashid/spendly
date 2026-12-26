import {expect,it} from 'vitest';
import {homeLayout} from './homeLayout';
it.each([[320,568],[360,640],[375,667],[393,765],[412,915],[640,360],[760,350],[844,390],[880,700],[1440,900]])('fits %i x %i',(width,height)=>{
  const {size,wide,body,pad,gap}=homeLayout(width,height,true,34);
  expect(size).toBeGreaterThanOrEqual(44);
  expect(size*4+24).toBeLessThanOrEqual(pad);
  expect((wide?body+pad+32:body)+32).toBeLessThanOrEqual(width);
  if(wide)expect(size*5+gap*4+24).toBeLessThanOrEqual(height);
  if(!wide&&height>=720)expect(size*5+gap*5+82+314+34).toBeLessThanOrEqual(height);
  if(!wide&&height===640)expect(size*5+gap*5+70+278+34).toBeLessThanOrEqual(height);
  if(height<=390)expect(wide).toBe(true);
});
// Desktop shell: content width is max(640, window width - 248 sidebar - 48 padding).
// The row holds body + 24 gap + keypad card (pad + 36), so that sum must fit.
it.each([[640,700],[728,768],[879,768],[880,700],[1144,900]])('desktop shell two columns fit %i x %i',(width,height)=>{
  const {size,wide,body,pad}=homeLayout(width,height,true,34,true);
  expect(wide).toBe(true);
  expect(size).toBeGreaterThanOrEqual(44);
  expect(size*4+24).toBeLessThanOrEqual(pad);
  expect(body+24+pad+36).toBeLessThanOrEqual(width);
});
