'use strict';

/**
 * Formats real FIX 4.2 tag=value order messages for the audit log. Tags
 * and semantics are accurate (35=D is genuinely NewOrderSingle, 54=1 is
 * genuinely Buy, 39=2 is genuinely Filled); the order itself is not real
 * and is never transmitted anywhere. SOH (0x01) field separators are
 * rendered as "|" for human readability, as is conventional in FIX logs.
 */

let seq = 0;

function nextOrderId() {
  seq += 1;
  return `QRM-${Date.now().toString(36).toUpperCase()}-${seq}`;
}

function encode(fields) {
  return fields.map(([tag, val]) => `${tag}=${val}`).join('|');
}

function newOrderSingle({ side, symbol, qty, orderId }) {
  return encode([
    ['8', 'FIX.4.2'],
    ['35', 'D'], // NewOrderSingle
    ['49', 'QUORUM-DESK'],
    ['56', 'OMS'],
    ['11', orderId],
    ['55', symbol],
    ['54', side === 'LONG' ? '1' : '2'], // 1=Buy, 2=Sell
    ['38', String(qty)],
    ['40', '1'], // Market order
    ['59', '0'], // Day
    ['60', new Date().toISOString()],
  ]);
}

function executionReport({ side, symbol, qty, orderId, price }) {
  return encode([
    ['8', 'FIX.4.2'],
    ['35', '8'], // ExecutionReport
    ['49', 'OMS'],
    ['56', 'QUORUM-DESK'],
    ['11', orderId],
    ['17', `EX-${orderId}`],
    ['150', 'F'], // ExecType = Trade
    ['39', '2'], // OrdStatus = Filled
    ['55', symbol],
    ['54', side === 'LONG' ? '1' : '2'],
    ['38', String(qty)],
    ['32', String(qty)], // LastQty
    ['31', price.toFixed(2)], // LastPx
    ['60', new Date().toISOString()],
  ]);
}

module.exports = { nextOrderId, newOrderSingle, executionReport };
