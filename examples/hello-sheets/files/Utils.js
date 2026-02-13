/**
 * Utility functions — shared across all files
 *
 * In GAS, all files share a single global scope.
 * Functions defined here are available in Code.js and vice versa.
 */

function formatDate(date) {
  var d = new Date(date);
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function logSheet(sheet) {
  Logger.log("Sheet: " + sheet.getName());
}
