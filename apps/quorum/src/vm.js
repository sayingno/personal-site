'use strict';

/**
 * The runtime target for the Quorum compiler. A virtual machine with
 * exactly one instruction: PRINT. Since the optimizer already folded any
 * actual computation away at compile time, this VM's entire job is to
 * take the bytecode's precomputed value and emit it as output -- which it
 * does with complete architectural seriousness.
 */

function run(bytecode) {
  const output = [];
  for (const instr of bytecode) {
    switch (instr.op) {
      case 'PRINT':
        output.push(instr.value);
        break;
      default:
        throw new Error(`Illegal instruction: ${instr.op} (this VM only implements PRINT)`);
    }
  }
  return { output, value: output[output.length - 1] };
}

module.exports = { run };
