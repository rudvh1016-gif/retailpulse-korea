import assert from 'node:assert/strict';
import test from 'node:test';
import {buildShiftStoreChecks} from '../lib/shift-store-checks';

test('fashion stock checks explain saleable-stock FIFO and retain three steps in every locale',()=>{
 for(const [lang,term] of [['ko','선입선출'],['en','first-in, first-out'],['zh','先进先出'],['ja','先入れ先出し']] as const){
  const [stock,offer]=buildShiftStoreChecks('fashion',lang);
  assert.equal(stock.id,'display-stock');assert.equal(stock.details.length,3);
  assert.ok(stock.summary.includes(term));assert.ok(stock.details[0].includes(term));
  assert.equal(offer.id,'price-offer');
 }
 const [stock]=buildShiftStoreChecks('fashion','ko');
 assert.match(stock.details[0],/예약·불량 등 판매 제외/);
 assert.match(stock.details[0],/먼저 입고된 판매 가능 상품부터 진열·판매/);
 assert.match(stock.details[2],/기존 상품을 먼저 판매할 수 있도록/);
 assert.match(stock.details[2],/선입선출 점검·보충·포장 담당/);
});

test('Korean store checks cover customer questions within the existing saved categories',()=>{
 const [beauty,offer]=buildShiftStoreChecks('beauty','ko');
 assert.match(beauty.details[0],/테스터.*색상 번호.*새 제품/);
 assert.match(offer.details[1],/쿠폰.*카드.*최종 금액/);
 assert.match(offer.details[2],/사은품.*할인 전.*할인 후/);
 const [orders,menu]=buildShiftStoreChecks('food','ko');
 assert.match(orders.details[0],/품절/);
 assert.match(menu.details[1],/바리스타/);
 const [bottles,cartons]=buildShiftStoreChecks('liquor','ko');
 assert.match(bottles.title,/주류/);
 assert.match(bottles.details[1],/한 병 가격과 두 병의 총액/);
 assert.match(cartons.title,/담배/);
 assert.match(cartons.details[0],/한 갑.*한 보루/);
 assert.match(cartons.details[2],/도착지 세관/);
 for(const check of [beauty,offer,orders,menu,bottles,cartons]){
  assert.equal(check.details.length,3);
  assert.ok(check.details.every(step=>!step.endsWith('.')));
 }
});
