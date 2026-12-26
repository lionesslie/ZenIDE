import * as monaco from "monaco-editor";
import catalog from "../../languages.json";

let registered = false;

export function registerExtraLanguages(): void {
  if (registered) return;
  registered = true;

  // Monaco's bundled grammars stay lazy. Supply a lightweight lexical fallback
  // only for languages that do not ship a grammar (Godot, Zig, WGSL, etc.).
  const known = new Set(monaco.languages.getLanguages().map((language) => language.id));
  for (const language of catalog) {
    if (known.has(language.id) || ["toml", "cmake", "plaintext"].includes(language.id)) continue;
    monaco.languages.register({ id: language.id, aliases: [language.label], extensions: language.extensions.map((ext) => "." + ext), filenames: language.filenames });
    const hashComments = ["gdscript", "gdresource", "makefile", "gitignore", "nix", "nim", "julia", "r", "perl", "ruby", "elixir", "yaml", "shell"].includes(language.id);
    const dashComments = ["haskell", "lua", "sql", "vhdl"].includes(language.id);
    const lineComment = hashComments ? "#" : dashComments ? "--" : "//";
    monaco.languages.setLanguageConfiguration(language.id, {
      comments: { lineComment, blockComment: ["/*", "*/"] },
      brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
      autoClosingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: "(", close: ")" }, { open: '"', close: '"' }, { open: "'", close: "'" }],
    });
    monaco.languages.setMonarchTokensProvider(language.id, {
      keywords: "if else elif then end endif for while do loop break continue return switch case match when try catch finally throw raise class struct enum interface impl trait extends implements import from use using include package module namespace export public private protected static const let var val def fn func function fun proc async await yield new delete this self super true false null nil None True False void int float double string bool char vec2 vec3 vec4 mat4 uniform layout in out extends signal onready preload load get set pass and or not is as with where type pub mut mod unsafe extern virtual override abstract readonly sealed record data constructor println print echo begin done fi local global repeat until goto sizeof typedef template union auto volatile signed unsigned ref out inout buffer attribute varying precision highp mediump lowp discard attribute tool class_name event delegate internal partial required init select join create table insert into update values order group by having limit distinct union all desc asc primary key default nulls transaction commit rollback extends endfunc endfunction endclass endmodule endinterface endpackage endprocess architecture entity port generic process library endcase generate always initial assign wire reg logic input output parameter endgenerate endtask subroutine program implicit contains result allocatable dimension integer real logical character enddo endselect endtype endsubroutine endprogram".split(" "),
      tokenizer: {
        root: [
          [hashComments ? /#.*$/ : dashComments ? /--.*$/ : /\/\/.*$/, "comment"],
          [/\/\*/, "comment", "@comment"],
          [/"/, "string", "@string"],
          [/'(?:[^'\\]|\\.)*'/, "string"],
          [/\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/, "number"],
          [/[a-zA-Z_$][\w$]*/, { cases: { "@keywords": "keyword", "@default": "identifier" } }],
          [/[{}()[\]]/, "@brackets"], [/[+\-*/%=!<>|&^~?:]+/, "operator"], [/[.,;]/, "delimiter"],
        ],
        comment: [[/[^*/]+/, "comment"], [/\*\//, "comment", "@pop"], [/[*/]/, "comment"]],
        string: [[/[^"\\]+/, "string"], [/\\./, "string.escape"], [/"/, "string", "@pop"]],
      },
    });
  }

  monaco.languages.register({ id: "toml", extensions: [".toml"] });
  monaco.languages.setLanguageConfiguration("toml", {
    comments: { lineComment: "#" },
    brackets: [
      ["[", "]"],
      ["{", "}"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "[", close: "]" },
      { open: "{", close: "}" },
      { open: "(", close: ")" },
    ],
  });
  monaco.languages.setMonarchTokensProvider("toml", {
    tokenizer: {
      root: [
        [/#.*$/, "comment"],
        [/^\s*\[\[?[^\]]*\]\]?\s*$/, "keyword"],
        [/[A-Za-z0-9_.-]+(?=\s*=)/, "type.identifier"],
        [/"/, { token: "string", next: "@basicString" }],
        [/'/, { token: "string", next: "@literalString" }],
        [/\b(true|false)\b/, "keyword"],
        [/\b\d{4}-\d{2}-\d{2}([Tt ].*)?\b/, "number"],
        [/\b\d+(\.\d+)?([eE][+-]?\d+)?\b/, "number"],
        [/[{}[\],=]/, "delimiter"],
      ],
      basicString: [
        [/[^"\\]+/, "string"],
        [/\\./, "string.escape"],
        [/"/, { token: "string", next: "@pop" }],
      ],
      literalString: [
        [/[^']+/, "string"],
        [/'/, { token: "string", next: "@pop" }],
      ],
    },
  });

  monaco.languages.register({ id: "cmake", extensions: [".cmake"] });
  monaco.languages.setLanguageConfiguration("cmake", {
    comments: { lineComment: "#" },
    brackets: [
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
  });
  monaco.languages.setMonarchTokensProvider("cmake", {
    tokenizer: {
      root: [
        [/#.*$/, "comment"],
        [/\b(cmake_minimum_required|project|add_executable|add_library|target_link_libraries|target_include_directories|set|find_package|include_directories|add_subdirectory|if|elseif|else|endif|foreach|endforeach|function|endfunction|macro|endmacro)\b/i, "keyword"],
        [/\$\{[^}]*\}/, "variable"],
        [/"[^"]*"/, "string"],
        [/\b(ON|OFF|TRUE|FALSE)\b/i, "keyword"],
        [/\b\d+(\.\d+)*\b/, "number"],
        [/[()]/, "delimiter"],
      ],
    },
  });
}
