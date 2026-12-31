import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const TOAST_METHODS = new Set(["error", "success", "info", "warning", "message"]);

function walk(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    if (!/\.(tsx?|tsx)$/.test(entry.name)) return [];
    if (entry.name.includes(".test.")) return [];
    return [path];
  });
}

function isTranslationCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (!ts.isIdentifier(callee)) return false;
  return callee.text === "t" || /^t[A-Z]/.test(callee.text);
}

function hasRawMessage(node: ts.Node, _sourceFile: ts.SourceFile): boolean {
  if (ts.isCallExpression(node)) {
    if (isTranslationCall(node)) return false;
    return false;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text.trim().length > 0;
  }
  if (ts.isTemplateExpression(node)) return true;
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return hasRawMessage(node.expression, _sourceFile);
  }
  if (ts.isConditionalExpression(node)) {
    return (
      hasRawMessage(node.whenTrue, _sourceFile) ||
      hasRawMessage(node.whenFalse, _sourceFile)
    );
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
      return hasRawMessage(node.right, _sourceFile);
    }
    if (
      operator === ts.SyntaxKind.BarBarToken ||
      operator === ts.SyntaxKind.QuestionQuestionToken ||
      operator === ts.SyntaxKind.PlusToken
    ) {
      return (
        hasRawMessage(node.left, _sourceFile) ||
        hasRawMessage(node.right, _sourceFile)
      );
    }
    return false;
  }
  return false;
}

function isToastCall(node: ts.CallExpression): boolean {
  const expression = node.expression;
  if (!ts.isPropertyAccessExpression(expression)) return false;
  if (!ts.isIdentifier(expression.expression)) return false;
  return (
    expression.expression.text === "toast" &&
    TOAST_METHODS.has(expression.name.text)
  );
}

describe("toast messages are localized", () => {
  it("has no literal toast messages outside t()", () => {
    const sourceRoot = join(process.cwd(), "src");
    const violations: string[] = [];

    for (const file of walk(sourceRoot)) {
      const sourceFile = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );

      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && isToastCall(node)) {
          const message = node.arguments[0];
          if (message && hasRawMessage(message, sourceFile)) {
            const position = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(sourceFile),
            );
            violations.push(
              `${relative(process.cwd(), file)}:${position.line + 1}: ${node.getText(sourceFile).slice(0, 160)}`,
            );
          }
        }
        ts.forEachChild(node, visit);
      };

      visit(sourceFile);
    }

    expect(violations).toEqual([]);
  });
});
