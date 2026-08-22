'use strict';

/**
 * A complete compiler pipeline -- lexer, recursive-descent parser, AST,
 * constant-folding optimizer, and bytecode codegen -- for a language with
 * exactly one legal program shape: TOGGLE(<bool>);
 *
 * The optimizer resolves the TOGGLE call to its boolean result at compile
 * time (constant folding), which means by the time we reach codegen there
 * is nothing left to compute -- so the target VM only needs one opcode:
 * PRINT. All of the actual "work" of this toggle happens in the optimizer
 * pass; the VM's job is purely ceremonial.
 */

// ---- Lexer -----------------------------------------------------------

const TOKEN_SPEC = [
  [/^\s+/, null],
  [/^TOGGLE/, 'IDENT'],
  [/^\(/, 'LPAREN'],
  [/^\)/, 'RPAREN'],
  [/^;/, 'SEMI'],
  [/^true|^false/, 'BOOL'],
];

function tokenize(source) {
  const tokens = [];
  let rest = source;
  while (rest.length) {
    let matched = false;
    for (const [regex, type] of TOKEN_SPEC) {
      const m = regex.exec(rest);
      if (m) {
        matched = true;
        if (type) tokens.push({ type, value: m[0] });
        rest = rest.slice(m[0].length);
        break;
      }
    }
    if (!matched) throw new Error(`Unexpected token near: "${rest.slice(0, 10)}"`);
  }
  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

// ---- Parser (recursive descent) --------------------------------------

function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const expect = (type) => {
    const tok = tokens[pos];
    if (tok.type !== type) throw new Error(`Parse error: expected ${type}, got ${tok.type}`);
    pos += 1;
    return tok;
  };

  // program -> callExpression ';'? EOF
  function parseProgram() {
    const expr = parseCallExpression();
    if (peek().type === 'SEMI') pos += 1;
    expect('EOF');
    return { type: 'Program', body: expr };
  }

  function parseCallExpression() {
    const callee = expect('IDENT').value;
    expect('LPAREN');
    const arg = parseBooleanLiteral();
    expect('RPAREN');
    return { type: 'CallExpression', callee, arguments: [arg] };
  }

  function parseBooleanLiteral() {
    const tok = expect('BOOL');
    return { type: 'BooleanLiteral', value: tok.value === 'true' };
  }

  return parseProgram();
}

// ---- Optimizer: constant folding --------------------------------------

const PURE_FUNCTIONS = {
  TOGGLE: (b) => !b,
};

function optimize(ast) {
  const expr = ast.body;
  if (expr.type === 'CallExpression' && PURE_FUNCTIONS[expr.callee]) {
    const arg = expr.arguments[0];
    if (arg.type === 'BooleanLiteral') {
      const folded = PURE_FUNCTIONS[expr.callee](arg.value);
      return {
        type: 'Program',
        body: { type: 'BooleanLiteral', value: folded },
        optimizations: [`constant-folded ${expr.callee}(${arg.value}) -> ${folded}`],
      };
    }
  }
  return { ...ast, optimizations: [] };
}

// ---- Codegen: bytecode for a PRINT-only VM ----------------------------

function codegen(optimizedAst) {
  const expr = optimizedAst.body;
  if (expr.type !== 'BooleanLiteral') {
    throw new Error('codegen only supports fully-folded boolean programs (this compiler has one job)');
  }
  return [{ op: 'PRINT', value: expr.value }];
}

/**
 * Compiles and returns the full pipeline trace for a single toggle of
 * `currentValue`.
 */
function compileToggle(currentValue) {
  const source = `TOGGLE(${currentValue});`;
  const tokens = tokenize(source);
  const ast = parse(tokens);
  const optimizedAst = optimize(ast);
  const bytecode = codegen(optimizedAst);
  return { source, tokens, ast, optimizedAst, bytecode };
}

module.exports = { tokenize, parse, optimize, codegen, compileToggle };
