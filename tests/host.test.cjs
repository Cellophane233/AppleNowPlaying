// Exercise the actual closure with a minimal DVA store, Webpack runtime and DOM.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'playing.js'), 'utf8');
const script = new vm.Script(source.replace('  plugin.onLoad(() => {', `
  globalThis.api = {
    host, setTakeover(value) { takeover = value; },
    paint(elements, list) {
      view = elements;
      queueView = list;
      snapshot = host.read();
      renderMetadata();
      renderQueue();
    }
  };
  plugin.onLoad(() => {`), { filename: 'playing.js' });

function element() {
  return {
    dataset: {}, children: [], hidden: true, setAttribute() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren() { this.children = []; },
  };
}

function fixture({ provider = true } = {}) {
  const track = { id: 1, name: 'track', artists: [{ id: 2, name: 'a' }, { id: 3, name: 'b' }], album: { id: 4, name: 'album' } };
  const entry = { resourceId: 42, resourceType: 'track', track: { id: 42, name: 'next' } };
  const state = {
    playing: { curTrack: track, curPlaying: { resourceId: 1 }, playingMode: 'playRandom' },
    playingList: { curPlayingList: [entry] }, 'async:action': {},
  };
  const actions = [];
  const store = { getState: () => state, dispatch(action) { actions.push(action); } };
  const root = provider ? { __reactContainerTest: { memoizedProps: { store } } } : {};
  const cache = {};
  const webpackJsonp = [];
  webpackJsonp.push = ([, modules]) => Object.values(modules)[0](null, null, { c: cache });
  const context = {
    window: { webpackJsonp }, AbortController, matchMedia: () => ({ matches: false }),
    localStorage: { getItem() { return null; }, setItem() {} },
    document: { getElementById: () => root, getElementsByTagName: () => [], createElement: element },
    plugin: { onLoad() {}, onConfig() {} },
  };
  script.runInNewContext(context);
  return { ...context.api, state, actions, store, cache, entry };
}

test('React Store can navigate and play a unique random-mode row without module 8', () => {
  const { host, actions, entry, setTakeover } = fixture();
  const { can } = host.read();
  assert.equal(can.navigate, false);
  assert.equal(can.metadataNav, true);
  assert.equal(can.queuePlay, true);
  assert.equal(can.queueNext, false);
  assert.equal(can.addPlaylist, false);
  for (const [kind, id] of [['artist', '2'], ['artist', '3'], ['album', '4']]) {
    assert.ok(host.navigate('1', kind, { id }));
    assert.equal(actions.at(-1).payload.data.resource.id, id);
    assert.equal(actions.at(-1).payload.data.resourceType, kind);
  }
  host.playQueue('42', 'track');
  assert.deepEqual(actions.map(a => a.payload.actionId), ['link', 'link', 'link', 'play']);
  assert.equal(actions.at(-1).payload.data.resource, entry);
  setTakeover(false);
  assert.equal(host.read().can.navigate, true);
});

test('delayed actions update visible links and rows without changing the song or queue', () => {
  const { paint, state, store, cache } = fixture();
  cache[8] = { exports: { a: { app: { _store: store } } } };
  const view = Object.fromEntries(['title', 'sub', 'statusSong', 'alias', 'quality', 'queueMenu', 'queueSource'].map(k => [k, element()]));
  const list = { updates: 0, capture() {}, restore() {}, scrollTo() {}, set() { this.updates++; } };
  for (const [ready, updates] of [[false, 1], [true, 2], [true, 2], [false, 3]]) {
    if (ready) state['async:action'] = {};
    else delete state['async:action'];
    paint(view, list);
    assert.equal(view.sub.children.filter(n => n.dataset).length, ready ? 3 : 0);
    assert.equal(list.updates, updates);
  }
});

test('the native modal service is required only for the playlist and restored after cancel', () => {
  const { host, cache, actions } = fixture();
  const openModal = () => {};
  const service = { openModal, closeModel() {} };
  assert.equal(host.read().can.addPlaylist, false);
  cache[31] = { exports: { default: service } };
  assert.equal(host.read().can.addPlaylist, true);
  const bridge = host.playlistOverlay(element(), {});
  assert.notEqual(service.openModal, openModal);
  assert.ok(host.addToPlaylist('1'));
  assert.equal(actions[0].payload.actionId, 'favorite');
  bridge.release();
  assert.equal(service.openModal, openModal);
});

for (const slot of [7, 8]) {
  test('DVA Store in slot ' + slot + ' works without a React fallback', () => {
    const { host, actions, entry, cache, store, setTakeover } = fixture({ provider: false });
    cache[slot] = { exports: { a: { app: { _store: store } } } };
    assert.equal(host.read().can.queuePlay, true);
    assert.equal(host.playQueue('42', 'track'), 'sent');
    assert.equal(actions[0].payload.data.resource, entry);
    assert.equal(actions[0].payload.eventType, 'dbClick');
    assert.equal(host.read().can.navigate, false);
    setTakeover(false);
    assert.ok(host.navigate('1', 'song'));
    assert.equal(actions.at(-1).type, 'playing/openVinylPage');
  });
}

test('stale, missing, duplicate and unavailable targets do not dispatch play', () => {
  const { host, actions, entry, state, store } = fixture();
  assert.equal(host.navigate('99', 'album', { id: 4 }), false);
  assert.equal(host.playQueue('42', 'localTrack'), 'missing');
  state.playingList.curPlayingList.push(entry);
  assert.equal(host.playQueue('42', 'track'), 'duplicate');
  state.playingList.curPlayingList = [entry];
  delete state['async:action'];
  assert.equal(host.playQueue('42', 'track'), 'unavailable');
  assert.equal(host.navigate('1', 'artist', { id: 2 }), false);
  state['async:action'] = {};
  store.dispatch = null;
  assert.equal(host.playQueue('42', 'track'), 'unavailable');
  store.dispatch = () => { throw Error('rejected'); };
  assert.equal(host.playQueue('42', 'track'), 'failed');
  store.dispatch = () => false;
  assert.equal(host.playQueue('42', 'track'), 'failed');
  assert.equal(actions.length, 0);
});
