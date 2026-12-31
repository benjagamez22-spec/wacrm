import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const SCOPED_FILES = [
  "src/components/inbox/message-composer.tsx",
  "src/components/inbox/message-thread.tsx",
  "src/components/settings/whatsapp-config.tsx",
  "src/components/settings/members-tab.tsx",
  "src/components/settings/invite-member-dialog.tsx",
  "src/components/contacts/contact-detail-view.tsx",
  "src/components/flows/forms/node-config-form.tsx",
];

const RAW_TEXT_ATTRIBUTES = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "placeholder",
  "title",
  "alt",
]);

describe("UI literals in the pending surfaces are localized", () => {
  it("has no literal text in user-facing JSX attributes or text nodes", () => {
    const violations: string[] = [];

    for (const file of SCOPED_FILES) {
      const sourceFile = ts.createSourceFile(
        file,
        readFileSync(join(process.cwd(), file), "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );

      const visit = (node: ts.Node) => {
        if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
          if (
            RAW_TEXT_ATTRIBUTES.has(node.name.text) &&
            node.initializer &&
            ts.isStringLiteral(node.initializer) &&
            node.initializer.text.trim().length > 0
          ) {
            const position = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(sourceFile),
            );
            violations.push(
              `${relative(process.cwd(), file)}:${position.line + 1}: ${node.getText(sourceFile).slice(0, 140)}`,
            );
          }
        }
        if (
          ts.isJsxText(node) &&
          /\p{L}/u.test(node.text.replace(/&(?:[a-zA-Z]+|#\d+);/g, "").trim())
        ) {
          const position = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(sourceFile),
          );
          violations.push(
            `${relative(process.cwd(), file)}:${position.line + 1}: ${node.getText(sourceFile).trim().slice(0, 140)}`,
          );
        }
        ts.forEachChild(node, visit);
      };

      visit(sourceFile);
    }

    expect(violations).toEqual([]);
  });
});
