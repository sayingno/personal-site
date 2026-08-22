'use strict';

/**
 * A market data feed for QRM, a fictional, self-referential ticker (this
 * application trades a security named after itself). Price is a bounded
 * random walk updated on a timer. It is purely decorative: nothing in the
 * order pipeline reads it to decide whether an order is accepted, priced,
 * or routed. It exists only so the P&L math has a number to work with.
 *
 * This is a local simulation only. It has no network connection to any
 * real market data provider, exchange, or broker.
 */

const { EventEmitter } = require('events');

class MarketDataFeed extends EventEmitter {
  constructor({ symbol = 'QRM', startPrice = 100, tickIntervalMs = 400, volatility = 0.18 } = {}) {
    super();
    this.symbol = symbol;
    this.price = startPrice;
    this.tickIntervalMs = tickIntervalMs;
    this.volatility = volatility;
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const drift = (Math.random() - 0.5) * 2 * this.volatility;
      this.price = Math.max(0.01, Math.round((this.price + drift) * 100) / 100);
      this.emit('tick', { symbol: this.symbol, price: this.price, timestamp: Date.now() });
    }, this.tickIntervalMs);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  getPrice() {
    return this.price;
  }
}

module.exports = { MarketDataFeed };
