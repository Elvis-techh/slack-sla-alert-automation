/**
 * Small stand-ins for the Google Apps Script services that Slack_SLA_Alert.js
 * calls: SpreadsheetApp, PropertiesService, UrlFetchApp, Logger, Utilities
 * and ScriptApp.
 *
 * They let the real script run unchanged in a browser (the demo) and in Node
 * (the tests). Nothing here talks to Google or Slack: the "sheet" is data you
 * pass in, and every Slack post is recorded instead of sent.
 *
 * Only the behaviour the script relies on is copied, following the Apps
 * Script reference. It is not a full emulator.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FakeGoogle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // A cell is either a plain value, or { v: rawValue, d: 'display text' }.
  function rawOf(cell) {
    if (cell && typeof cell === 'object' && 'v' in cell) return cell.v;
    return cell === undefined || cell === null ? '' : cell;
  }

  function displayOf(cell) {
    if (cell && typeof cell === 'object' && 'v' in cell) {
      return 'd' in cell ? String(cell.d) : displayOf(cell.v);
    }
    if (cell === undefined || cell === null) return '';
    return String(cell);
  }

  function isEmptyRow(row) {
    return !row || row.every(function (c) { return displayOf(c) === ''; });
  }

  /**
   * @param {Object} options
   * @param {Object<string, function(): Array[]>} options.sheets
   *   Sheet name -> function returning every row, header row first.
   * @param {Object<string, string>} [options.properties] Script properties.
   * @param {function(string, Object, number): {code: number, body: string}} [options.slack]
   *   Decides the reply to each post (url, params, attempt number for this
   *   message). Default: 200 "ok", like a working Slack webhook.
   * @param {function(): number} [options.clock] Returns the current time in ms.
   */
  function create(options) {
    options = options || {};
    var sheets = options.sheets || {};
    var properties = Object.assign({}, options.properties || {});
    var slack = options.slack || function () { return { code: 200, body: 'ok' }; };
    var clock = options.clock || function () { return Date.now(); };

    var record = { log: [], requests: [], sleeps: [], triggers: [] };

    function makeSheet(name) {
      var getRows = sheets[name];
      return {
        getName: function () { return name; },
        getLastRow: function () {
          var rows = getRows();
          var last = rows.length;
          while (last > 0 && isEmptyRow(rows[last - 1])) last--;
          return last;
        },
        getRange: function (row, column, numRows, numColumns) {
          if (numRows === undefined) numRows = 1;
          if (numColumns === undefined) numColumns = 1;
          if (numRows < 1) throw new Error('The number of rows in the range must be at least 1.');
          if (numColumns < 1) throw new Error('The number of columns in the range must be at least 1.');
          function grid(pick) {
            var rows = getRows();
            var out = [];
            for (var r = 0; r < numRows; r++) {
              var src = rows[row - 1 + r] || [];
              var line = [];
              for (var c = 0; c < numColumns; c++) line.push(pick(src[column - 1 + c]));
              out.push(line);
            }
            return out;
          }
          return {
            getValues: function () { return grid(rawOf); },
            getDisplayValues: function () { return grid(displayOf); }
          };
        }
      };
    }

    var SpreadsheetApp = {
      openById: function (id) {
        if (options.spreadsheetId && id !== options.spreadsheetId) {
          throw new Error('Unexpected error while getting the method or property openById on object SpreadsheetApp.');
        }
        return {
          getId: function () { return id; },
          getSheetByName: function (name) {
            return Object.prototype.hasOwnProperty.call(sheets, name) ? makeSheet(name) : null;
          }
        };
      },
      flush: function () {}
    };

    var PropertiesService = {
      getScriptProperties: function () {
        return {
          getProperty: function (key) {
            return Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : null;
          },
          setProperty: function (key, value) { properties[key] = String(value); return this; }
        };
      }
    };

    var lastText = null;
    var attempt = 0;
    var UrlFetchApp = {
      fetch: function (url, params) {
        params = params || {};
        var payload = params.payload;
        var parsed = null;
        try { parsed = JSON.parse(payload); } catch (e) { parsed = null; }
        var text = parsed && parsed.text;
        attempt = text === lastText ? attempt + 1 : 1;
        lastText = text;
        var reply = slack(url, params, attempt) || { code: 200, body: 'ok' };
        record.requests.push({ url: url, params: params, payload: parsed, code: reply.code, body: reply.body, at: clock() });
        if (reply.code >= 400 && !params.muteHttpExceptions) {
          throw new Error('Request failed for ' + url + ' returned code ' + reply.code + '. Truncated server response: ' + reply.body);
        }
        return {
          getResponseCode: function () { return reply.code; },
          getContentText: function () { return reply.body; }
        };
      }
    };

    var Logger = {
      log: function (message) { record.log.push({ message: String(message), at: clock() }); return Logger; }
    };

    var Utilities = {
      sleep: function (ms) { record.sleeps.push(ms); }
    };

    var ScriptApp = {
      getProjectTriggers: function () { return record.triggers.slice(); },
      deleteTrigger: function (trigger) {
        record.triggers = record.triggers.filter(function (t) { return t !== trigger; });
      },
      newTrigger: function (handler) {
        var spec = { handler: handler };
        var builder = {
          timeBased: function () { return builder; },
          everyHours: function (n) { spec.everyHours = n; return builder; },
          nearMinute: function (m) { spec.nearMinute = m; return builder; },
          create: function () {
            var trigger = {
              getHandlerFunction: function () { return handler; },
              everyHours: spec.everyHours,
              nearMinute: spec.nearMinute
            };
            record.triggers.push(trigger);
            return trigger;
          }
        };
        return builder;
      }
    };

    return {
      globals: {
        SpreadsheetApp: SpreadsheetApp,
        PropertiesService: PropertiesService,
        UrlFetchApp: UrlFetchApp,
        Logger: Logger,
        Utilities: Utilities,
        ScriptApp: ScriptApp
      },
      record: record,
      properties: properties
    };
  }

  return { create: create };
});
