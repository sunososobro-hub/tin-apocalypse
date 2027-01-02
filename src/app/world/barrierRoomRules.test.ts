import getBarrierRoomRules from './barrierRoomRules';
import getMapmoor from '~/lib/mapmoor';

test('config.json names nothing mapmoor does not know, and a wall in the middle of a street of 6 m can still get off it', () => {
	const {getBarrierRoomDefaults} = getMapmoor() as any;
	const rules = getBarrierRoomRules('');

	expect(Object.keys(getBarrierRoomDefaults())).toEqual(expect.arrayContaining(Object.keys(rules)));
	expect(rules.most).toBeGreaterThan(6 / 2 + rules.room + 0.8 / 2);
});

test('?barriers=0 leaves them where the map has them', () => {
	expect(getBarrierRoomRules('?barriers=0')).toBe(null);
	expect(getBarrierRoomRules('?fly')).not.toBe(null);
});
