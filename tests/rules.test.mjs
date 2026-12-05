import test from "node:test";
import assert from "node:assert/strict";
import {MENU,RULES,validateCart} from "../lib/rules.ts";
const line=(quantity,dropId="pilot",menuId="classic")=>({quantity,dropId,menuId});
test("approved capacity and six signatures",()=>{assert.equal(MENU.length,6);assert.equal(RULES.pilotCapacity,25);assert.equal(RULES.dropCapacity,40);assert.equal(RULES.intervalMinutes,20)});
test("1–4 potatoes in one drop",()=>{for(let n=1;n<=4;n++)assert.deepEqual(validateCart([line(n)]),{ok:true,quantity:n});assert.equal(validateCart([line(2),line(2,"pilot","hotbox")]).ok,true)});
test("reject invalid quantities and empty cart",()=>{for(const q of [0,-1,1.1,NaN,Infinity,5])assert.equal(validateCart([line(q)]).ok,false);assert.equal(validateCart([]).ok,false)});
test("reject aggregate overflow, mixed drops, duplicate and unknown items",()=>{assert.equal(validateCart([line(3),line(2,"pilot","hotbox")]).ok,false);assert.equal(validateCart([line(1),line(1,"regular","hotbox")]).ok,false);assert.equal(validateCart([line(1),line(1)]).ok,false);assert.equal(validateCart([line(1,"pilot","custom")]).ok,false)});
