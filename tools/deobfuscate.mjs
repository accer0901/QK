import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
import _generate from "@babel/generator";
import * as t from "@babel/types";

const traverse = _traverse.default || _traverse;
const generate = _generate.default || _generate;

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(import.meta.dirname, "output");
fs.mkdirSync(OUT_DIR, { recursive: true });

function isValidIdent(name) {
  return t.isValidIdentifier(name, false) && name !== "eval" && name !== "arguments";
}

function evalStaticNumeric(node) {
  if (!node) return null;
  if (t.isNumericLiteral(node)) return node.value;
  if (t.isUnaryExpression(node)) {
    const v = evalStaticNumeric(node.argument);
    if (v === null) return null;
    if (node.operator === "-") return -v;
    if (node.operator === "+") return +v;
    if (node.operator === "~") return ~v;
  }
  if (t.isBinaryExpression(node)) {
    const l = evalStaticNumeric(node.left);
    const r = evalStaticNumeric(node.right);
    if (l === null || r === null) return null;
    switch (node.operator) {
      case "+": return l + r;
      case "-": return l - r;
      case "*": return l * r;
      case "/": return r !== 0 ? l / r : null;
      case "%": return r !== 0 ? l % r : null;
      case "<<": return l << r;
      case ">>": return l >> r;
      case ">>>": return l >>> r;
      case "|": return l | r;
      case "&": return l & r;
      case "^": return l ^ r;
    }
  }
  return null;
}

function evalSimpleBool(node) {
  if (t.isBooleanLiteral(node)) return node.value;
  if (t.isUnaryExpression(node) && node.operator === "!") {
    if (t.isArrayExpression(node.argument) && node.argument.elements.length === 0) return false;
    if (t.isNumericLiteral(node.argument)) return !node.argument.value;
    const inner = evalSimpleBool(node.argument);
    if (inner !== null) return !inner;
  }
  return null;
}

function containsCallTo(node, fnName) {
  let found = false;
  traverse(node, {
    noScope: true,
    CallExpression(p) {
      if (t.isIdentifier(p.node.callee, { name: fnName })) {
        found = true;
        p.stop();
      }
    }
  });
  return found;
}

function findStringArrayAndDecoder(ast) {
  let strArrayName = null;
  let strArrayNode = null;
  let decoderName = null;
  let decoderNode = null;
  let rotateStmt = null;

  for (const stmt of ast.program.body) {
    if (
      t.isFunctionDeclaration(stmt) &&
      stmt.id &&
      stmt.params.length === 0 &&
      t.isBlockStatement(stmt.body) &&
      stmt.body.body.length >= 2 &&
      t.isVariableDeclaration(stmt.body.body[0])
    ) {
      const decl = stmt.body.body[0].declarations[0];
      if (
        decl &&
        t.isArrayExpression(decl.init) &&
        decl.init.elements.length > 50 &&
        decl.init.elements.every((el) => t.isStringLiteral(el))
      ) {
        strArrayName = stmt.id.name;
        strArrayNode = stmt;
        break;
      }
    }
  }

  if (strArrayName) {
    for (const stmt of ast.program.body) {
      if (t.isFunctionDeclaration(stmt) && stmt.id && stmt.id.name !== strArrayName) {
        if (containsCallTo(stmt, strArrayName)) {
          decoderName = stmt.id.name;
          decoderNode = stmt;
          break;
        }
      }
    }

    for (const stmt of ast.program.body) {
      if (t.isExpressionStatement(stmt)) {
        const expr = t.isSequenceExpression(stmt.expression)
          ? stmt.expression.expressions[0]
          : stmt.expression;
        if (
          t.isCallExpression(expr) &&
          expr.arguments.some((a) => t.isIdentifier(a, { name: strArrayName }))
        ) {
          rotateStmt = expr;
          break;
        }
      }
    }
  }

  return { strArrayName, strArrayNode, decoderName, decoderNode, rotateStmt };
}

function buildSandboxDecoder(strArrayNode, decoderNode, rotateStmt, decoderName) {
  // Clone decoder AST and strip any self-defending check inside it (like indexOf('\n'))
  const decoderClone = t.cloneNode(decoderNode, true);
  traverse(decoderClone, {
    noScope: true,
    CallExpression(p) {
      const code = generate(p.node, { minified: true }).code;
      if (code.includes("xyptrx") || (code.includes("indexOf") && code.includes("\\n"))) {
        if (t.isLogicalExpression(p.parent) && p.parent.operator === "&&") {
          p.parentPath.replaceWith(t.booleanLiteral(false));
        }
      }
    }
  });

  const parts = [
    generate(strArrayNode, { minified: true }).code,
    generate(decoderClone, { minified: true }).code,
  ];
  if (rotateStmt) {
    parts.push(`void (${generate(rotateStmt, { minified: true }).code});`);
  }
  const ctx = vm.createContext({
    parseInt,
    decodeURIComponent,
    escape,
    unescape,
    String,
    RegExp,
    Boolean,
    Math,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
  });
  vm.runInContext(parts.join("\n"), ctx);
  const fn = ctx[decoderName];
  if (typeof fn !== "function") {
    throw new Error(`Failed to initialize sandbox decoder ${decoderName}`);
  }
  return fn;
}

function deobfuscateFile(relInput, relOutput) {
  const inputPath = path.join(ROOT, relInput);
  const outputPath = path.join(OUT_DIR, relOutput);
  const source = fs.readFileSync(inputPath, "utf8");
  const ast = parse(source, { sourceType: "script", errorRecovery: false });

  const { strArrayName, strArrayNode, decoderName, decoderNode, rotateStmt } =
    findStringArrayAndDecoder(ast);
  if (!strArrayName || !decoderName) {
    throw new Error(`Could not locate string array / decoder in ${relInput}`);
  }

  const rootFn = buildSandboxDecoder(strArrayNode, decoderNode, rotateStmt, decoderName);

  // Map from Babel Binding -> JS function(arg0, arg1)
  const bindingFns = new Map();
  traverse(ast, {
    Program(p) {
      const b = p.scope.getBinding(decoderName);
      if (b) bindingFns.set(b, rootFn);
    }
  });

  // Iteratively resolve wrapper functions and aliases until fixed point
  let changed = true;
  let pass = 0;
  while (changed && pass < 20) {
    changed = false;
    pass++;
    traverse(ast, {
      FunctionDeclaration(p) {
        if (!p.node.id) return;
        const selfBinding = p.parentPath.scope.getBinding(p.node.id.name);
        if (!selfBinding || bindingFns.has(selfBinding)) return;
        const body = p.node.body.body;
        if (body.length !== 1 || !t.isReturnStatement(body[0])) return;
        const ret = body[0].argument;
        if (!t.isCallExpression(ret) || !t.isIdentifier(ret.callee)) return;
        const targetBinding = p.scope.getBinding(ret.callee.name);
        if (!targetBinding || !bindingFns.has(targetBinding)) return;

        const targetFn = bindingFns.get(targetBinding);
        const paramNames = p.node.params.map((prm) => (t.isIdentifier(prm) ? prm.name : "_"));
        const retArgsSrc = ret.arguments.map((a) => generate(a, { minified: true }).code).join(", ");
        try {
          const compiled = new Function(
            "__target",
            ...paramNames,
            `return __target(${retArgsSrc});`
          ).bind(null, targetFn);
          bindingFns.set(selfBinding, compiled);
          changed = true;
        } catch {
          // Skip non-trivial wrappers
        }
      },
      VariableDeclarator(p) {
        if (!t.isIdentifier(p.node.id) || !t.isIdentifier(p.node.init)) return;
        const selfBinding = p.scope.getBinding(p.node.id.name);
        const targetBinding = p.scope.getBinding(p.node.init.name);
        if (selfBinding && targetBinding && bindingFns.has(targetBinding) && !bindingFns.has(selfBinding)) {
          bindingFns.set(selfBinding, bindingFns.get(targetBinding));
          changed = true;
        }
      }
    });
  }

  console.log(`[${relInput}] Resolved ${bindingFns.size} decoder/wrapper bindings in ${pass} passes.`);

  // Replace all static decoder calls with string literals
  let decodedCount = 0;
  traverse(ast, {
    CallExpression(p) {
      if (!t.isIdentifier(p.node.callee)) return;
      const b = p.scope.getBinding(p.node.callee.name);
      if (!b || !bindingFns.has(b)) return;
      const args = p.node.arguments.map((a) => evalStaticNumeric(a));
      if (args.some((v) => v === null)) return;
      try {
        const val = bindingFns.get(b)(...args);
        if (typeof val === "string") {
          p.replaceWith(t.stringLiteral(val));
          decodedCount++;
        }
      } catch {
        // Leave untouched if runtime args needed
      }
    }
  });
  console.log(`[${relInput}] Decoded ${decodedCount} string calls.`);

  // Fold constant string concatenations, booleans, numbers, and member expressions
  for (let i = 0; i < 4; i++) {
    traverse(ast, {
      UnaryExpression(p) {
        const b = evalSimpleBool(p.node);
        if (b !== null) {
          p.replaceWith(t.booleanLiteral(b));
          return;
        }
        const n = evalStaticNumeric(p.node);
        if (n !== null && !t.isNumericLiteral(p.node)) {
          p.replaceWith(t.numericLiteral(n));
        }
      },
      NumericLiteral(p) {
        if (p.node.extra && p.node.extra.raw && p.node.extra.raw.startsWith("0x")) {
          delete p.node.extra;
        }
      },
      BinaryExpression(p) {
        if (p.node.operator === "+" && t.isStringLiteral(p.node.left) && t.isStringLiteral(p.node.right)) {
          p.replaceWith(t.stringLiteral(p.node.left.value + p.node.right.value));
          return;
        }
        if (p.node.operator !== "+" || (!t.isStringLiteral(p.node.left) && !t.isStringLiteral(p.node.right))) {
          const n = evalStaticNumeric(p.node);
          if (n !== null && Number.isFinite(n)) {
            p.replaceWith(t.numericLiteral(n));
          }
        }
      },
      MemberExpression(p) {
        if (p.node.computed && t.isStringLiteral(p.node.property) && isValidIdent(p.node.property.value)) {
          p.node.computed = false;
          p.node.property = t.identifier(p.node.property.value);
        }
      }
    });
  }

  // Unflatten control flow switch loops: const arr = "2|0|1".split("|"); let i = 0; while(true) { switch(arr[i++]) ... break; }
  let unflattened = 0;
  traverse(ast, {
    WhileStatement(p) {
      if (!t.isBooleanLiteral(p.node.test, { value: true })) return;
      if (!t.isBlockStatement(p.node.body) || p.node.body.body.length < 1) return;
      const sw = p.node.body.body[0];
      if (!t.isSwitchStatement(sw)) return;
      if (!t.isMemberExpression(sw.discriminant) || !t.isIdentifier(sw.discriminant.object)) return;
      const arrName = sw.discriminant.object.name;
      const arrBinding = p.scope.getBinding(arrName);
      if (!arrBinding || !arrBinding.path.isVariableDeclarator()) return;
      const init = arrBinding.path.node.init;
      if (
        !t.isCallExpression(init) ||
        !t.isMemberExpression(init.callee) ||
        !t.isIdentifier(init.callee.property, { name: "split" }) ||
        !t.isStringLiteral(init.callee.object)
      ) {
        return;
      }
      const order = init.callee.object.value.split("|");
      const caseMap = new Map();
      for (const c of sw.cases) {
        if (t.isStringLiteral(c.test)) {
          const stmts = c.consequent.filter((s) => !t.isContinueStatement(s));
          caseMap.set(c.test.value, stmts);
        }
      }
      const expanded = [];
      for (const k of order) {
        const stmts = caseMap.get(k);
        if (!stmts) return;
        expanded.push(...stmts);
      }
      // Remove the order array and index variable declarations if easy, replace while with statements
      p.replaceWithMultiple(expanded);
      unflattened++;
    }
  });
  if (unflattened > 0) {
    console.log(`[${relInput}] Unflattened ${unflattened} switch-loop blocks.`);
  }

  // Remove unused decoder/wrapper functions and top-level rotation + string array
  for (const b of bindingFns.keys()) {
    if (b.path && !b.path.removed) {
      try {
        b.path.scope.crawl();
        const refreshed = b.path.scope.getBinding(b.identifier.name);
        if (refreshed && refreshed.references === 0) {
          b.path.remove();
        }
      } catch {
        // Safe skip
      }
    }
  }

  // Remove top-level rotation IIFE and string-array declaration if no longer referenced
  ast.program.body = ast.program.body.filter((stmt) => {
    if (stmt === strArrayNode) return false;
    if (t.isFunctionDeclaration(stmt) && stmt.id && stmt.id.name === decoderName) return false;
    if (t.isExpressionStatement(stmt)) {
      if (t.isSequenceExpression(stmt.expression)) {
        stmt.expression.expressions = stmt.expression.expressions.filter((expr) => {
          return !(
            t.isCallExpression(expr) &&
            expr.arguments.some((a) => t.isIdentifier(a, { name: strArrayName }))
          );
        });
        return stmt.expression.expressions.length > 0;
      }
      if (
        t.isCallExpression(stmt.expression) &&
        stmt.expression.arguments.some((a) => t.isIdentifier(a, { name: strArrayName }))
      ) {
        return false;
      }
    }
    return true;
  });

  const outCode = generate(ast, {
    compact: false,
    jsescOption: { minimal: true }
  }).code;

  fs.writeFileSync(outputPath, outCode, "utf8");
  console.log(`[${relInput}] Wrote readable output to ${outputPath} (${(outCode.length / 1024).toFixed(1)} KB)`);
}

deobfuscateFile("game-debug2.js", "game-debug2.readable.js");
deobfuscateFile("vendor/polyfills.js", "polyfills.readable.js");
