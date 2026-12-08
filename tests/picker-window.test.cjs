const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const event = () => ({ addListener(fn) { this.listener = fn; } });
const settings = { displayMode: 'window', pickerBounds: { width: 400, height: 650, left: 10, top: 20 } };
const created = [], focused = [], removed = [], popups = [];
let nextId = 100;
const messenger = {
    composeScripts: { register: async () => {} },
    compose: { getComposeDetails: async () => ({}) },
    composeAction: { setPopup: async value => popups.push(value.popup), onClicked: event() },
    runtime: { getURL: path => 'moz-extension://test/' + path, onMessage: event() },
    storage: { local: { get: async () => ({ ...settings }) }, onChanged: event() },
    tabs: { query: async () => [], executeScript: async () => {}, sendMessage: async () => ({ focus: true }), onRemoved: event(), onCreated: event() },
    windows: {
        get: async () => ({ focused: composeFocused, ...composeBounds }),
        create: async data => { created.push(data); return { id: nextId++, left: data.left, top: data.top, width: data.width, height: data.height }; },
        update: async id => focused.push(id),
        remove: async id => removed.push(id), onRemoved: event(), onFocusChanged: event()
    }
};
let composeFocused = true;
// The saved picker bounds are left 10, top 20, 400 x 650.
let composeBounds = { state: 'normal', left: 500, top: 20, width: 800, height: 700 };
const scope = vm.createContext({ messenger, console, setTimeout });
vm.runInContext(fs.readFileSync('thunderbird/emoji@ganss.org/background.js', 'utf8'), scope);
const flush = () => new Promise(resolve => setImmediate(resolve));
(async () => {
    await flush();
    messenger.composeAction.onClicked.listener({ id: 1 });
    await flush();
    assert.equal(created.length, 1);
    assert.match(created[0].url, /composeTab=1$/);
    assert.equal(created[0].width, 400);
    messenger.composeAction.onClicked.listener({ id: 1 });
    await flush();
    assert.deepEqual(focused, [100]);
    assert.equal(created.length, 1, 'Repeated clicks must reuse the picker');
    const sender = { tab: { id: 1, windowId: 10, type: 'messageCompose' } };
    const send = request => messenger.runtime.onMessage.listener(request, sender);
    await send({ command: 'emojiEditorFocus', focused: false });
    assert.equal((await send({ command: 'emojiGetDestination', tabId: 1 })).body, false);
    // Leaving the compose window must retain the last destination.
    composeFocused = false;
    await send({ command: 'emojiEditorFocus', focused: false });
    assert.equal((await send({ command: 'emojiGetDestination', tabId: 1 })).body, false);
    await send({ command: 'emojiEditorFocus', focused: true });
    await send({ command: 'emojiEditorFocus', focused: false });
    assert.equal((await send({ command: 'emojiGetDestination', tabId: 1 })).body, true);
    messenger.composeAction.onClicked.listener({ id: 2 });
    await flush();
    assert.match(created[1].url, /composeTab=2/);
    messenger.tabs.onRemoved.listener(1);
    await flush();
    assert.deepEqual(removed, [100]);
    messenger.windows.onRemoved.listener(101);
    messenger.composeAction.onClicked.listener({ id: 2 });
    await flush();
    assert.equal(created.length, 3, 'Closed picker must be recreated');
    // Auto-open is off by default.
    messenger.tabs.onCreated.listener({ id: 5, windowId: 50, type: 'messageCompose' });
    await flush();
    assert.equal(created.length, 3, 'New drafts must not open a picker unless enabled');
    settings.autoOpen = true;
    messenger.tabs.onCreated.listener({ id: 6, windowId: 60, type: 'mail' });
    await flush();
    assert.equal(created.length, 3, 'Non-compose tabs must be ignored');
    focused.length = 0;
    messenger.tabs.onCreated.listener({ id: 5, windowId: 50, type: 'messageCompose' });
    await flush();
    assert.equal(created.length, 4);
    assert.match(created[3].url, /composeTab=5$/);
    assert.deepEqual(focused, [50], 'Focus must return to the new draft');
    messenger.tabs.onCreated.listener({ id: 5, windowId: 50, type: 'messageCompose' });
    await flush();
    assert.equal(created.length, 4, 'Auto-open must not duplicate an existing picker');
    assert.deepEqual(focused, [50]);
    // A draft that would cover the picker must not be brought to the front.
    composeBounds = { state: 'normal', left: 0, top: 0, width: 800, height: 700 };
    messenger.tabs.onCreated.listener({ id: 9, windowId: 90, type: 'messageCompose' });
    await flush();
    assert.equal(created.length, 5);
    assert.deepEqual(focused, [50], 'An overlapping draft must leave the picker in front');
    composeBounds = { state: 'maximized', left: 2000, top: 0, width: 800, height: 700 };
    messenger.tabs.onCreated.listener({ id: 10, windowId: 100, type: 'messageCompose' });
    await flush();
    assert.equal(created.length, 6);
    assert.deepEqual(focused, [50], 'A maximized draft must leave the picker in front');
    settings.displayMode = 'popup';
    messenger.storage.onChanged.listener({ displayMode: { newValue: 'popup' } }, 'local');
    await flush();
    assert.equal(popups.at(-1), 'chrome/content/emoji.html');
    assert.deepEqual(removed, [100, 102, 103, 104, 105]);
    const manifest = JSON.parse(fs.readFileSync('thunderbird/emoji@ganss.org/manifest.json'));
    assert.equal(manifest.experiment_apis, undefined);
    assert.deepEqual(manifest.permissions, ['storage', 'compose']);
    console.log('Picker reuse, draft binding, cleanup, auto-open, mode switching, and permissions passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
