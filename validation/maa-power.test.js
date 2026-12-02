const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const model = {
  name: 'Power settings', freq: 14.1, ground: { type: 0, height: 0 }, z0: 50,
  seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, comment: 'Keep this note.',
  wires: [{ x1: 0, y1: -5, z1: 10, x2: 0, y2: 5, z2: 10, r: 0.001, seg: 21 }],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: []
};
const write = feed => MM.toMAA({ ...model, feed });
const readTags = (...tags) => MM.parseMAA(write() + tags.join('\r\n') + '\r\n').feed;
const feedRow = 'Sommerwire FEED: RG-58, 10, 50, 0.66, 0, 0, lib';

for (const pw of [1000, 0]) {
  test(pw + ' W survives a save without an active cable', () => {
    for (const feed of [{ pw }, { pw, cable: 'RG-58', len: 0, duty: 0.44, amb: 40 }]) {
      const file = write(feed), back = MM.parseMAA(file);
      assert.ok(!file.includes('Sommerwire FEED:'));
      assert.deepEqual(back.feed, { duty: feed.duty ?? 1, amb: feed.amb ?? 50, pw });
      assert.equal(back.comment, model.comment);
      assert.equal(MM.feedOf(back), null);
    }
  });
}

test('with coax, the FEED watts field preserves explicit zero', () => {
  const file = write({ cable: 'RG-58', len: 10, pw: 0, duty: 0.5, amb: 0 });
  assert.match(file, /Sommerwire FEED:[^\r\n]+, 0\r\n/);
  assert.match(file, /Sommerwire DUTY: 0.5, 0\r\n/);
  const fd = MM.parseMAA(file).feed;
  assert.equal(fd.pw, 0);
  assert.equal(fd.duty, 0.5);
  assert.equal(fd.amb, 0);
});

test('legacy FEED and DUTY fields and default exports stay compatible', () => {
  assert.deepEqual(readTags('Sommerwire DUTY: 0.44'), { duty: 0.44 });
  assert.deepEqual(readTags('Sommerwire DUTY: 0.44, 40'), { duty: 0.44, amb: 40 });
  for (const last of ['', ', ', ', unknown']) assert.equal(readTags(feedRow + last).pw, 100);
  const duty = 'Sommerwire DUTY: 0.44, 40', feed = feedRow + ', 12.5';
  assert.deepEqual(readTags(feed, duty), readTags(duty, feed));
  assert.equal(readTags(feed, duty).pw, 12.5);
  assert.equal(write({ pw: 100, duty: 1, amb: 50 }), write());
  assert.match(write({ pw: 100, duty: 0.44, amb: 40 }), /Sommerwire DUTY: 0.44, 40\r\n/);
});

test('a FEED record owns cable watts in either comment order', () => {
  const duty = 'Sommerwire DUTY: 0.5, 0, 800', feed = feedRow + ', 0';
  for (const fd of [readTags(feed, duty), readTags(duty, feed)]) {
    assert.equal(fd.pw, 0);
    assert.equal(fd.amb, 0);
    assert.equal(fd.duty, 0.5);
  }
});
