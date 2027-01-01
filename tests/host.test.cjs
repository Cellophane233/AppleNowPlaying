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
    setDetails(value) { details = value; },
    needsDetails(song) { preferences.alias = 'hidden'; return needsDetails(song); },
    rows() { return queueRows; },
    nextQueueSong,
    openMenu(elements, trigger) {
      page = { isConnected: true, querySelector: () => trigger };
      view = elements;
      snapshot = host.read();
      showTrackMenu();
    },
    async clickLink(target, toast) {
      activity = new AbortController();
      page = { contains: () => true, hidden: false };
      view = { menu: { contains: () => false, hidden: true }, toast };
      snapshot = host.read();
      await handleClick({ target: { closest: selector => selector === 'button' ? target : null } });
    },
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
    setTimeout() {}, clearTimeout() {},
    localStorage: { getItem() { return null; }, setItem() {} },
    document: { getElementById: () => root, getElementsByTagName: () => [], createElement: element },
    plugin: { onLoad() {}, onConfig() {} },
  };
  script.runInNewContext(context);
  return { ...context.api, state, actions, store, cache, entry, root, context };
}

test('local tracks fall back to their origin only when the online ID is invalid', () => {
  const { state, host } = fixture();
  const origin = { id: 456 };
  state.playing.curPlaying = { resourceType: 'localTrack', localTrack: { origin } };
  for (const id of ['0', -1, '-1', 0, undefined, 'bad']) {
    state.playing.onlineResourceId = id;
    assert.equal(host.read().songId, '456');
  }
  state.playing.onlineResourceId = '123';
  assert.equal(host.read().songId, '123');
  state.playing.onlineResourceId = '0';
  origin.id = -1;
  assert.equal(host.read().songId, '');
});

test('refreshing track details keeps the focused artist and respects focus outside the menu', () => {
  const f = fixture();
  const { document } = f.context;
  Object.assign(f.context, { innerWidth: 800, innerHeight: 600 });
  document.createElement = () => ({ ...element(), focus() { document.activeElement = this; } });
  const trigger = document.createElement();
  trigger.getBoundingClientRect = () => ({ right: 300, bottom: 40 });
  const menu = {
    ...element(), style: {}, getBoundingClientRect: () => ({ width: 220, height: 180 }),
    contains(node) { return this.children.includes(node); },
    querySelector() { return this.children.find(button => !button.disabled); },
  };
  const view = { menu, rowMenu: element(), sourcePanel: element(), queueMenu: element(), alias: element() };
  const open = () => f.openMenu(view, trigger);
  f.state.playing.curTrack.artists.unshift({ name: 'new' });
  open();
  assert.equal(document.activeElement.dataset.id, '2');
  menu.children.find(button => button.dataset.id === '3').focus();
  f.setDetails({ id: '1', artists: [{ name: 'new', id: 5 }] });
  open();
  assert.equal(menu.children[1].dataset.id, '5');
  assert.ok(menu.contains(document.activeElement));
  assert.equal(document.activeElement.dataset.id, '3');
  f.setDetails({ id: '1', artists: [{ name: 'new', id: '3' }] });
  open();
  assert.equal(menu.children.filter(button => button.dataset.id === '3').length, 1);
  assert.equal(document.activeElement.textContent, '歌手：b');
  // The host itself can already supply two labels for the same ID.
  f.state.playing.curTrack.artists[0].id = 3;
  open();
  assert.equal(document.activeElement.textContent, '歌手：b');
  const outside = document.createElement();
  outside.focus();
  open();
  assert.equal(document.activeElement, outside);
  menu.children.find(button => button.dataset.id === '3').focus();
  delete f.state['async:action'];
  open();
  assert.equal(document.activeElement, trigger);
});

test('React Store can navigate and play a unique random-mode row without module 8', async () => {
  const { host, actions, entry, setTakeover } = fixture();
  const { can } = host.read();
  assert.equal(can.navigate, false);
  assert.equal(can.metadataNav, true);
  assert.equal(can.queuePlay, true);
  assert.equal(can.queueNext, false);
  assert.equal(can.addPlaylist, false);
  for (const [kind, id] of [['artist', '2'], ['artist', '3'], ['album', '4']]) {
    assert.ok(await host.navigate('1', kind, { id }));
    assert.equal(actions.at(-1).payload.data.resource.id, id);
    assert.equal(actions.at(-1).payload.data.resourceType, kind);
  }
  assert.equal(await host.playQueue('42', 'track'), 'sent');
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

test('the native modal service is required only for the playlist and restored after cancel', async () => {
  const { host, cache, actions } = fixture();
  const openModal = () => {};
  const service = { openModal, closeModel() {} };
  assert.equal(host.read().can.addPlaylist, false);
  cache[31] = { exports: { default: service } };
  assert.equal(host.read().can.addPlaylist, true);
  const bridge = host.playlistOverlay(element(), {});
  assert.notEqual(service.openModal, openModal);
  assert.ok(await host.addToPlaylist('1'));
  assert.equal(actions[0].payload.actionId, 'favorite');
  bridge.release();
  assert.equal(service.openModal, openModal);
});

for (const slot of [7, 8]) {
  test('DVA Store in slot ' + slot + ' works without a React fallback', async () => {
    const { host, actions, entry, cache, store, setTakeover } = fixture({ provider: false });
    cache[slot] = { exports: { a: { app: { _store: store } } } };
    assert.equal(host.read().can.queuePlay, true);
    assert.equal(await host.playQueue('42', 'track'), 'sent');
    assert.equal(actions[0].payload.data.resource, entry);
    assert.equal(actions[0].payload.eventType, 'dbClick');
    assert.equal(host.read().can.navigate, false);
    setTakeover(false);
    assert.ok(await host.navigate('1', 'song'));
    assert.equal(actions.at(-1).type, 'playing/openVinylPage');
  });
}

test('stale, missing, duplicate and unavailable targets do not dispatch play', async () => {
  const { host, actions, entry, state, store } = fixture();
  assert.equal(await host.navigate('99', 'album', { id: 4 }), false);
  assert.equal(await host.playQueue('42', 'localTrack'), 'missing');
  state.playingList.curPlayingList.push(entry);
  assert.equal(await host.playQueue('42', 'track'), 'duplicate');
  state.playingList.curPlayingList = [entry];
  delete state['async:action'];
  assert.equal(await host.playQueue('42', 'track'), 'unavailable');
  assert.equal(await host.navigate('1', 'artist', { id: 2 }), false);
  state['async:action'] = {};
  store.dispatch = null;
  assert.equal(await host.playQueue('42', 'track'), 'unavailable');
  store.dispatch = () => { throw Error('rejected'); };
  assert.equal(await host.playQueue('42', 'track'), 'failed');
  store.dispatch = () => false;
  assert.equal(await host.playQueue('42', 'track'), 'failed');
  assert.equal(actions.length, 0);
});

const moduleWith = store => ({ exports: { a: { app: { _store: store } } } });

function render(f) {
  const view = Object.fromEntries(['title', 'sub', 'statusSong', 'alias', 'quality', 'queueMenu', 'queueSource'].map(k => [k, element()]));
  const list = { capture() {}, restore() {}, scrollTo() {}, set() {} };
  f.paint(view, list);
  return view;
}

test('invalid or incomplete candidates never hide a working DVA or React Store', async () => {
  for (const broken of [{}, { getState() { throw Error('uninitialized'); } }, { getState: () => ({}) },
    { getState: () => ({ playing: {} }), dispatch() {} }]) {
    const f = fixture({ provider: false });
    f.cache[8] = moduleWith(broken);
    f.cache[7] = moduleWith(f.store);
    assert.equal(await f.host.playQueue('42', 'track'), 'sent');
    assert.equal(f.actions.length, 1);
  }
  const f = fixture();
  f.cache[8] = moduleWith({ getState: () => ({ playing: {} }) });
  f.cache[7] = moduleWith({});
  assert.equal(f.host.read().can.metadataNav, true);
  f.root.__reactContainerTest.memoizedProps.store.getState = () => ({});
  assert.equal(f.host.read().can.metadataNav, false);
  f.root.__reactContainerTest.child = { memoizedProps: { store: fixture().store } };
  assert.equal(f.host.read().can.metadataNav, true);
});

test('replacing the React provider moves subscriptions and commands off the old Store', async () => {
  const f = fixture(), next = fixture();
  const events = [];
  f.store.subscribe = () => { events.push('old'); return () => events.push('off-old'); };
  next.store.subscribe = () => { events.push('new'); return () => events.push('off-new'); };
  const stop = f.host.watch(() => {});
  assert.equal(f.host.read().id, '1');
  next.state.playing.curTrack.id = 97;
  next.state.playing.curPlaying.resourceId = 97;
  next.entry.resourceId = 65;
  f.root.__reactContainerTest.memoizedProps.store = next.store;
  assert.equal(await f.host.addToPlaylist('1'), false);
  assert.equal(f.host.read().id, '97');
  assert.equal(await f.host.playQueue('65', 'track'), 'sent');
  assert.equal(f.actions.length, 0);
  assert.equal(next.actions.length, 1);
  // A React root may still point at the previous fiber after a commit.
  f.root.__reactContainerTest.stateNode = { current: { child: { memoizedProps: { store: f.store } } } };
  assert.equal(f.host.trackId(), '1');
  stop();
  assert.deepEqual(events, ['old', 'off-old', 'new', 'off-new']);
});

test('an initialized but empty Store cannot mask the current song and queue', async () => {
  for (const slot of [7, 8, 'react']) {
    const f = fixture({ provider: slot === 'react' });
    const empty = { playing: {}, 'async:action': {}, playingList: { curPlayingList: [] } };
    f.cache[slot === 8 ? 7 : 8] = moduleWith({ getState: () => empty, dispatch() {} });
    if (slot !== 'react') f.cache[slot] = moduleWith(f.store);
    assert.equal(f.host.read().id, '1');
    assert.equal(await f.host.playQueue('42', 'track'), 'sent');
    assert.equal(f.actions.length, 1);
  }
  const f = fixture({ provider: false });
  f.cache[8] = moduleWith({ getState: () => ({ playing: {}, 'async:action': {} }), dispatch() {} });
  assert.equal(f.host.ready(), true);
  f.cache[8] = moduleWith({ getState: () => ({ ...f.state, playingList: { curPlayingList: [] } }), dispatch() {} });
  f.cache[7] = moduleWith(f.store);
  assert.equal(await f.host.playQueue('42', 'track'), 'sent');
  assert.equal(f.actions.length, 1);
});

test('queue rows, play and edits agree on zero, duplicated and opaque IDs', async () => {
  const f = fixture();
  f.state.playingList.curPlayingList = [0, '0', 42, '42', 'file-a'].map(resourceId => ({ resourceId, resourceType: 'track' }));
  render(f);
  for (const row of f.rows().slice(0, 4)) {
    assert.equal(row.playable, false);
    assert.equal(row.editable, false);
  }
  for (const id of [0, '0', '', null]) {
    assert.equal(await f.host.playQueue(id, 'track'), 'missing');
    assert.equal(await f.host.mutateQueue('remove', id, 'track'), false);
  }
  assert.equal(await f.host.playQueue('42', 'track'), 'duplicate');
  assert.equal(await f.host.mutateQueue('remove', '42', 'track'), false);
  assert.equal(f.actions.length, 0);
  assert.equal(await f.host.playQueue('file-a', 'track'), 'sent');
  assert.equal(await f.host.mutateQueue('remove', 'file-a', 'track'), true);
  f.state.playingList.curPlayingList = [{ resourceId: '0' }];
  render(f);
  assert.equal(f.rows()[0].playable, false);
  assert.equal(f.rows()[0].editable, false);
});

test('queue highlight and next placement use the same typed current resource', async () => {
  const f = fixture();
  const { state, entry, actions, host } = f;
  state.playing.playingMode = 'playOrder';
  state.playing.curPlaying = { resourceId: 42, resourceType: 'localTrack' };
  state.playingList.curPlayingList = [entry, { ...entry, resourceId: 77 },
    { ...entry, resourceType: 'localTrack' }, { ...entry, resourceId: 88 }, { ...entry, resourceId: 99 }];
  render(f);
  assert.equal(f.rows().findIndex(row => row.current), 2);
  assert.equal(f.host.read().songId, '');
  state.playing.onlineResourceId = 123;
  assert.equal(f.host.read().songId, '123');
  assert.equal(await host.mutateQueue('next', '99', 'track'), true);
  assert.equal(actions[0].payload.options.offset, 3);
  assert.equal(await host.mutateQueue('next', '88', 'track'), false);
  state.playing.curPlaying.resourceType = 'track';
  render(f);
  assert.equal(f.rows().findIndex(row => row.current), 0);
  delete state.playing.curPlaying.resourceType;
  render(f);
  assert.equal(f.rows().some(row => row.current), false);
  assert.equal(await host.mutateQueue('next', '99', 'track'), false);
  state.playing.curPlaying.resourceId = 77;
  render(f);
  assert.equal(f.rows().findIndex(row => row.current), 1);
  assert.equal(actions.length, 1);
});

test('lyrics prefetch follows the typed entry in display order and skips ambiguous IDs', () => {
  const f = fixture();
  f.state.playing.playingMode = 'playOrder';
  f.state.playing.curPlaying = { resourceId: 42, resourceType: 'downloadTrack' };
  f.state.playingList.curPlayingList = [
    { resourceId: 54, displayOrder: 3 },
    { resourceId: 42, resourceType: 'downloadTrack', displayOrder: 2 },
    { resourceId: 42, resourceType: 'track', displayOrder: 0 },
    { resourceId: 55, displayOrder: 1 },
  ];
  assert.equal(f.nextQueueSong(f.host.read()).id, '54');
  delete f.state.playing.curPlaying.resourceType;
  assert.equal(f.nextQueueSong(f.host.read()), undefined);
});

test('lyrics prefetch skips invalid IDs and never uses a local resource ID as an online ID', () => {
  const f = fixture();
  f.state.playing.playingMode = 'playOrder';
  const local = { resourceId: 100, resourceType: 'localTrack', track: { id: '0' }, localTrack: { origin: { id: 456 } } };
  f.state.playingList.curPlayingList = [{ resourceId: 1 }, local];
  for (const id of ['0', 0, -1, '-1', 'bad', undefined]) {
    local.trackId = id;
    assert.equal(f.nextQueueSong(f.host.read()).id, '456');
  }
  local.localTrack.origin.id = -1;
  assert.equal(f.nextQueueSong(f.host.read()), undefined);
  local.trackId = 123;
  assert.equal(f.nextQueueSong(f.host.read()).id, '123');
  local.onlineResourceId = '789';
  assert.equal(f.nextQueueSong(f.host.read()).id, '789');
  f.state.playingList.curPlayingList[1] = { id: 22, trackId: '0', resourceType: 'track' };
  assert.equal(f.nextQueueSong(f.host.read()).id, '22');
});

test('sorting stays available while removal waits for async:action', async () => {
  const { state, host, entry, actions } = fixture();
  state.playingList.curPlayingList.push({ ...entry, resourceId: 77 });
  delete state['async:action'];
  assert.equal(host.read().can.queueEdit, true);
  assert.equal(host.read().can.queueRemove, false);
  assert.equal(await host.mutateQueue('remove', '42', 'track'), false);
  assert.equal(await host.mutateQueue('down', '42', 'track'), true);
  state['async:action'] = {};
  assert.equal(host.read().can.queueRemove, true);
  assert.equal(await host.mutateQueue('remove', '42', 'track'), true);
  assert.equal(actions[0].type, 'playingList/sortPlayingList');
  assert.equal(actions[1].payload.actionId, 'removeFromPlayingList');
});

test('rejected and false async actions report failure through the UI and queue', async () => {
  const f = fixture();
  const { host, store, state, entry } = f;
  state.playingList.curPlayingList.push({ ...entry, resourceId: 77 });
  for (const dispatch of [async () => false, async () => { throw Error('effect rejected'); }]) {
    store.dispatch = dispatch;
    assert.equal(await host.playQueue('42', 'track'), 'failed');
    assert.equal(await host.addToPlaylist('1'), false);
    assert.equal(await host.mutateQueue('remove', '42', 'track'), false);
    assert.equal(await host.mutateQueue('down', '42', 'track'), false);
    const toast = element();
    await f.clickLink({ dataset: { action: 'detail-artist', id: '2', trackId: '1' } }, toast);
    assert.equal(toast.hidden, false);
    assert.match(toast.textContent, /暂时无法打开/);
  }
  store.dispatch = async () => undefined;
  assert.equal(await host.playQueue('42', 'track'), 'sent');
});

test('failed seek and volume commands fall back once, with no replay of stale requests', async () => {
  const { host, store, state, context } = fixture();
  const calls = [];
  store.dispatch = () => false;
  assert.equal(await host.seek('1', 10), false);
  assert.equal(await host.volume(.5), false);
  context.channel = { call(name, cb, args) { calls.push([name, args.at(-1)]); } };
  for (const dispatch of [() => false, () => { throw Error('dispatch'); }, async () => false, async () => { throw Error('rejected'); }]) {
    store.dispatch = dispatch;
    calls.length = 0;
    assert.equal(await host.seek('1', 10), true);
    assert.equal(await host.volume(.5), true);
    assert.deepEqual(calls, [['audioplayer.seek', 10], ['audioplayer.setVolume', .5]]);
  }
  calls.length = 0;
  store.dispatch = async () => true;
  assert.equal(await host.volume(.5), true);
  assert.equal(await host.seek('1', 30), true);
  store.dispatch = async () => false;
  const oldSeek = host.seek('1', 10);
  state.playing.playId = '1_new';
  assert.equal(await oldSeek, false);
  assert.equal(await host.volume(.4, () => false), false);
  assert.equal(await host.seek('1', 15, () => false), false);
  assert.deepEqual(calls, []);
});

test('missing IDs are filled only from matching song details and unambiguous credits', () => {
  const f = fixture();
  const { curTrack } = f.state.playing;
  assert.equal(f.needsDetails(f.host.read()), false);
  curTrack.artists = ['a', { name: 'b', id: 3 }];
  curTrack.album = { name: 'album', id: '0' };
  assert.equal(f.needsDetails(f.host.read()), true);
  const links = () => render(f).sub.children.filter(n => n.dataset).map(n => n.dataset.id);
  const data = { id: '1', ar: [{ name: 'b', id: 99 }, { name: 'a', id: 2 }], al: { name: 'album', id: 4 } };
  f.setDetails({ ...data, id: '7' });
  assert.deepEqual(links(), ['3']);
  f.setDetails(data);
  assert.deepEqual(links(), ['2', '3', '4']);
  assert.equal(curTrack.artists[0], 'a');
  assert.equal(curTrack.album.id, '0');
  f.setDetails({ ...data, ar: [...data.ar, { name: 'a', id: 8 }], al: { name: 'other', id: 4 } });
  assert.deepEqual(links(), ['3']);
  f.setDetails(data);
  curTrack.artists.push({ name: 'a' });
  assert.deepEqual(links(), ['3', '4']);
});
