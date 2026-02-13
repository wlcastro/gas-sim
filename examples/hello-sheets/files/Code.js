/**
 * hello-sheets — Example gas-sim project
 *
 * This demonstrates how to read and write to a Google Sheet
 * using gas-sim. The code is identical to what you'd write
 * in the Google Apps Script editor.
 *
 * Setup:
 *   1. Replace YOUR_SPREADSHEET_ID with a real spreadsheet ID
 *   2. Run: npx gas-sim auth
 *   3. Run: npx gas-sim run main
 */

function main() {
  // Open a spreadsheet by ID
  var ss = SpreadsheetApp.openById("YOUR_SPREADSHEET_ID");
  var sheet = ss.getActiveSheet();

  // Read a value
  var currentValue = sheet.getRange("A1").getValue();
  Logger.log("Current A1 value: " + currentValue);

  // Write a value
  sheet.getRange("A1").setValue("Hello from gas-sim!");
  Logger.log("Updated A1!");

  // Write multiple values
  sheet.getRange("A2").setValue(new Date().toString());
  sheet.getRange("A3").setValue(42);
}
