// ============================================================
// create-gas-script — Scaffold a new GAS project
// ============================================================
// Usage: npx create-gas-script my_project
//
// Creates:
//   my_project/
//   ├── gas.config.js
//   ├── files/
//   │   └── Code.js
//   └── .gitignore
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { styleText } from 'node:util';

const GAS_CONFIG_TEMPLATE = `// gas-sim project configuration
// See: https://github.com/wlcastro/gas-sim

module.exports = {
  // Path to the directory containing your GAS script files.
  // All .js files in this directory will be loaded into a shared global scope,
  // just like in the Google Apps Script editor.
  files: "./files",

  // Default entry function. If null, specify at runtime:
  //   npx gas-sim run <functionName>
  entry: null,

  // Google services to enable in the runtime.
  // Currently supported: "SpreadsheetApp"
  services: ["SpreadsheetApp"],

  // Time zone of the Apps Script project. \`npx gas-sim run\` runs in it
  // and \`npx gas-sim build\` writes it to appsscript.json.
  // timeZone: "America/Sao_Paulo",
};
`;

const CODE_JS_TEMPLATE = `/**
 * Example function — edit this to interact with your spreadsheet.
 *
 * Run with:
 *   npx gas-sim run main
 */
function main() {
  // Replace with your spreadsheet ID
  var ss = SpreadsheetApp.openById("YOUR_SPREADSHEET_ID");
  var sheet = ss.getActiveSheet();
  var range = sheet.getRange("A1");

  // Read a value
  var value = range.getValue();
  Logger.log("Current value of A1: " + value);

  // Write a value
  range.setValue("Hello from gas-sim!");
  Logger.log("Updated A1 with: Hello from gas-sim!");
}
`;

const PACKAGE_JSON_TEMPLATE = (name: string) => JSON.stringify(
  {
    name,
    version: "1.0.0",
    private: true,
    description: "Google Apps Script project powered by gas-sim",
    dependencies: {
      "gas-sim": "latest",
    },
  },
  null,
  2
) + '\n';

const GITIGNORE_TEMPLATE = `node_modules/
dist/
.env
.gas-sim/
`;

function main(): void {
  const projectName = process.argv[2];

  if (!projectName) {
    console.error(styleText('red', 'Usage: npx create-gas-script <project-name>'));
    process.exit(1);
  }

  const projectDir = path.resolve(process.cwd(), projectName);

  if (fs.existsSync(projectDir)) {
    console.error(styleText('red', `Directory "${projectName}" already exists.`));
    process.exit(1);
  }

  console.log(
    styleText('blue', `\n📦 Creating gas-sim project: `) +
    styleText(['white', 'bold'], projectName) +
    '\n'
  );

  // Create directories
  fs.mkdirSync(path.join(projectDir, 'files'), { recursive: true });

  // Write files
  fs.writeFileSync(
    path.join(projectDir, 'package.json'),
    PACKAGE_JSON_TEMPLATE(projectName)
  );
  fs.writeFileSync(
    path.join(projectDir, 'gas.config.js'),
    GAS_CONFIG_TEMPLATE
  );
  fs.writeFileSync(
    path.join(projectDir, 'files', 'Code.js'),
    CODE_JS_TEMPLATE
  );
  fs.writeFileSync(
    path.join(projectDir, '.gitignore'),
    GITIGNORE_TEMPLATE
  );

  console.log(styleText('green', '  ✓ Created package.json'));
  console.log(styleText('green', '  ✓ Created gas.config.js'));
  console.log(styleText('green', '  ✓ Created files/Code.js'));
  console.log(styleText('green', '  ✓ Created .gitignore'));

  console.log(styleText('blue', '\n🚀 Next steps:\n'));
  console.log(styleText('gray', `  cd ${projectName}`));
  console.log(styleText('gray', '  npm install               # Install dependencies'));
  console.log(styleText('gray', '  npx gas-sim auth          # Authenticate with Google'));
  console.log(styleText('gray', '  npx gas-sim run main      # Run your function'));
  console.log('');
  console.log(
    styleText('gray', '  Edit ') +
    styleText('white', 'files/Code.js') +
    styleText('gray', ' to write your GAS code.')
  );
  console.log('');
}

main();
