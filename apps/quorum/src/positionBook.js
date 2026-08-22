'use strict';

/**
 * Tracks the (one-lot, one-symbol) position and realized P&L. The
 * position can only ever be FLAT or LONG 1 share of QRM, but the P&L
 * arithmetic on entry and exit is real, computed from the live (fake)
 * market price at the moment of each fill.
 */

const fs = require('fs');
const path = require('path');

class PositionBook {
  constructor(filePath, { symbol = 'QRM', qty = 1 } = {}) {
    this.filePath = filePath;
    this.symbol = symbol;
    this.qty = qty;
    this.data = { side: 'FLAT', entryPrice: null, realizedPnl: 0, trades: [] };
    this._load();
  }

  _load() {
    try {
      this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.filePath, 'utf8')) };
    } catch (err) {
      // fresh install
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
  }

  /** Applies a fill that moves the position toward `targetSide` at `price`. */
  applyFill(targetSide, price) {
    if (targetSide === 'LONG' && this.data.side === 'FLAT') {
      this.data.side = 'LONG';
      this.data.entryPrice = price;
      this._save();
      return { realized: false, side: this.data.side };
    }
    if (targetSide === 'FLAT' && this.data.side === 'LONG') {
      const entryPrice = this.data.entryPrice;
      const pnl = Math.round((price - entryPrice) * this.qty * 100) / 100;
      this.data.realizedPnl = Math.round((this.data.realizedPnl + pnl) * 100) / 100;
      this.data.trades.unshift({ entryPrice, exitPrice: price, pnl, timestamp: Date.now() });
      this.data.trades = this.data.trades.slice(0, 50);
      this.data.side = 'FLAT';
      this.data.entryPrice = null;
      this._save();
      return { realized: true, pnl, entryPrice, exitPrice: price, side: this.data.side };
    }
    // Already at target side (shouldn't happen given the toggle always
    // flips), but don't lose the fill record if it does.
    this._save();
    return { realized: false, side: this.data.side };
  }

  getState(currentPrice) {
    const unrealizedPnl =
      this.data.side === 'LONG' && currentPrice != null
        ? Math.round((currentPrice - this.data.entryPrice) * this.qty * 100) / 100
        : 0;
    return { ...this.data, symbol: this.symbol, qty: this.qty, unrealizedPnl };
  }
}

module.exports = { PositionBook };
