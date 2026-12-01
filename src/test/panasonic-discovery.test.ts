import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
const req = createRequire(import.meta.url);
const { panasonicRequest, parsePanasonic } = req('../../public/downloads/ptzip-helper.cjs');
const tlv = (id: number, bytes: number[]) => [id >> 8, id & 255, bytes.length >> 8, bytes.length & 255, ...bytes];
const text = (s: string, n: number) => [...Buffer.from(s.padEnd(n, '\0'), 'latin1')];
function announcement() {
  const head = [0,1,1,0x75,0,0x0e, 0x20,0xc6,0xeb,0xef,0x6d,0xca, ...Array(46).fill(0)];
  return Buffer.from([...head, ...tlv(0x20,[192,168,1,147]), ...tlv(0x21,[255,255,255,0]), ...tlv(0x22,[192,168,1,1]),
    ...tlv(0x23,[0,0,0,0,0,0,0,0]), ...tlv(0x25,[0,80]), ...tlv(0xa7,text('AW-UE70',16)), ...tlv(0xa8,text('CAM:UE70',16)), 0xff,0xff,0,0]);
}
describe('Panasonic EasyIP discovery', () => {
  it('builds the same request bytes EasyIP sends, including checksum', () => {
    const pkt = panasonicRequest([0x00,0x1c,0x42,0x4b,0xbb,0xf8], [10,1,0,53]);
    expect(pkt.toString('hex').toUpperCase()).toBe('0001002A000D000000000000001C424BBBF80A010035000020111E11231F1E1913000000010000000000000000000000FFF00026002000210022002300250028004000410042004400A500A600A700A800AD00B300B400B700B8FFFF0FCC');
  });
  it('reads a camera on another subnet with its MAC, IP, mask and gateway', () => {
    expect(parsePanasonic(announcement())).toMatchObject({ mac:'20:C6:EB:EF:6D:CA', ip:'192.168.1.147', cidr:24, gateway:'192.168.1.1', port:80, name:'AW-UE70', model:'AW-UE70' });
  });
  it('ignores unrelated packets', () => {
    expect(parsePanasonic(Buffer.from('hello world'))).toBeNull();
  });
});
const h = req('../../public/downloads/ptzip-helper.cjs');
describe('Sony and Bonjour discovery', () => {
  it('sends the Sony ENQ:network search', () => {
    expect(h.SONY_ENQ.toString('hex')).toBe('02454e513a6e6574776f726bff03');
  });
  it('reads a Sony camera reply including other-subnet address', () => {
    const r = Buffer.concat([Buffer.from([2]), Buffer.from('MAC:08-00-46-aa-bb-cc\xffMODEL:BRC-X400\xffSOFTVERSION:2.10\xffIPADR:192.168.0.100\xffMASK:255.255.255.0\xffGATEWAY:192.168.0.1\xffNAME:CAM2\xff', 'latin1'), Buffer.from([3])]);
    expect(h.parseSony(r)).toMatchObject({ brand:'Sony', model:'BRC-X400', ip:'192.168.0.100', cidr:24, gateway:'192.168.0.1', name:'CAM2', firmware:'2.10' });
  });
  it('identifies a Blackmagic camera from a Bonjour reply', () => {
    const name = (s: string) => Buffer.concat([...s.split('.').map(l => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
    const ptrData = name('URSA Broadcast G2._blackmagic._tcp.local');
    const ans = Buffer.concat([name('_blackmagic._tcp.local'), Buffer.from([0,12,0,1,0,0,0,120,0,ptrData.length]), ptrData]);
    const a = Buffer.concat([name('ursa.local'), Buffer.from([0,1,0,1,0,0,0,120,0,4,192,168,10,50])]);
    const pkt = Buffer.concat([Buffer.from([0,0,0x84,0,0,0,0,2,0,0,0,0]), ans, a]);
    expect(h.parseMdns(pkt, '192.168.10.50')).toMatchObject({ brand:'Blackmagic', ip:'192.168.10.50', model:'URSA Broadcast G2' });
  });
});
import dgram from 'node:dgram';
describe('Cross-network Panasonic search', () => {
  it('finds a camera that answers by broadcast and reports a busy listening port', async () => {
    const cam = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    cam.on('message', () => { cam.setBroadcast(true); cam.send(announcement(), 10669, '255.255.255.255'); });
    await new Promise<void>(r => cam.bind(10670, () => r()));
    const d = h.newDiag();
    const rows = await h.udpSearch({ listenPort: 10669, destPort: 10670, d, key: (c: {mac:string}) => c.mac, parse: (b: Buffer) => h.parsePanasonic(b), packet: (r: {address:string}) => h.panasonicRequest([0,0,0,0,0,0], r.address.split('.').map(Number)) });
    cam.close();
    expect(d.sent).toBeGreaterThan(0);
    expect(rows.map((c: {ip:string}) => c.ip)).toEqual(['192.168.1.147']);
  }, 10000);
});
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const bin = '/tmp/ptzip-bcast-test';
let built = false;
try { execFileSync('cc', ['-O2', '-o', bin, 'electron/native/ptzip-bcast.c']); built = existsSync(bin); } catch { built = false; }
describe.skipIf(!built)('Adapter-pinned broadcast sender (desktop app)', () => {
  it('sends the search out each adapter and still hears the camera', async () => {
    const cam = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    cam.on('message', () => { cam.setBroadcast(true); cam.send(announcement(), 10669, '255.255.255.255'); });
    await new Promise<void>(r => cam.bind(10670, () => r()));
    process.env['PTZIP_BCAST'] = bin;
    const d = h.newDiag();
    try {
      const rows = await h.udpSearch({ listenPort: 10669, destPort: 10670, d, key: (c: {mac:string}) => c.mac, parse: (b: Buffer) => h.parsePanasonic(b), packet: (r: {address:string}) => h.panasonicRequest([0,0,0,0,0,0], r.address.split('.').map(Number)) });
      expect(d.errors).toEqual([]);
      expect(d.pinned).toBe(d.adapters);
      expect(rows.map((c: {ip:string}) => c.ip)).toEqual(['192.168.1.147']);
    } finally { delete process.env['PTZIP_BCAST']; cam.close(); }
  }, 10000);
});
describe('VISCA replies from Panasonic cameras', () => {
  it('labels a Panasonic camera answering the VISCA search as Panasonic', () => {
    const r = Buffer.concat([Buffer.from([2]), Buffer.from('MAC:20-C6-EB-EF-6D-CA\xffMODEL:AW-UE70\xffIPADR:192.168.1.147\xffMASK:255.255.255.0\xff', 'latin1'), Buffer.from([3])]);
    expect(h.parseSony(r)).toMatchObject({ brand: 'Panasonic', ip: '192.168.1.147' });
  });
});
describe('Panasonic AW-UE100 replying with an IPCARD model', () => {
  it('labels it Panasonic using its name and MAC', () => {
    const r = Buffer.concat([Buffer.from([2]), Buffer.from('MAC:4C-36-4E-78-29-51\xffMODEL:IPCARD\xffSOFTVERSION:02.45\xffIPADR:192.168.1.154\xffMASK:255.255.255.0\xffNAME:AW-UE100\xff', 'latin1'), Buffer.from([3])]);
    expect(h.parseSony(r)).toMatchObject({ brand: 'Panasonic', model: 'AW-UE100' });
  });
});
describe('Panasonic address change', () => {
  // Bytes recorded from Panasonic's own tool changing a camera to 10.1.0.216.
  const want = { mac: 'A8:13:74:76:A8:6B', ip: '10.1.0.216', cidr: 24, gateway: '10.1.0.1', dns1: '10.1.0.250', dns2: '10.1.0.251', port: 80 };
  const pcMac = [0x00, 0x1c, 0x42, 0x4b, 0xbb, 0xf8];
  const pcIp = [10, 1, 0, 53];
  it('builds the same change request Panasonic’s tool sends, including checksum', () => {
    expect(h.panasonicSetRequest(want, pcMac, pcIp).toString('hex')).toBe('000100af0002a8137476a86b001c424bbbf80a010035000120111e11231f1e191300000202000000000000000000000000000001030001000100002000040a0100d800210004ffffff00002200040a010001002300080a0100fa0a0100fb00250002005000400010fe80000000000000aa1374fffe76a86b004100100000000000000000000000000000000000420020000000000000000000000000000000000000000000000000000000000000000000440002005000a000040a0100d800a10004ffffff0000a200040a01000100a300080a0100fa0a0100fb00a6000192ffff219c');
  });
  it('recognises the camera’s acknowledgement and answers with the recorded confirmation', () => {
    const ack = Buffer.from('000100000003a8137476a86b001c424bbbf80a010035000120111e11231f1e1913000002020000000000000000000000ffff0848', 'hex');
    expect(h.parsePanasonicAck(ack, want.mac)).toMatchObject({ srcIp: '10.1.0.53' });
    expect(h.parsePanasonicAck(ack, 'A8:13:74:76:A8:6C')).toBeNull();
    // Newer models may pad the acknowledgement; its type and camera ID are what identify it.
    expect(h.parsePanasonicAck(Buffer.concat([ack, Buffer.alloc(8)]), want.mac)).toMatchObject({ srcIp: '10.1.0.53' });
    expect(h.panasonicConfirm(want.mac, pcMac, pcIp).toString('hex')).toBe('000100000004a8137476a86b001c424bbbf80a010035000220111e11231f1e1913000002020000000000000000000000ffff084a');
  });
  it('refuses unsafe changes before anything is sent', () => {
    expect(h.panasonicValidate(want)).toEqual(want);
    expect(() => h.panasonicValidate({ ...want, mac: 'Not reported' })).toThrow('hardware ID');
    expect(() => h.panasonicValidate({ ...want, ip: '8.8.8.8' })).toThrow('private');
    expect(() => h.panasonicValidate({ ...want, ip: '10.1.0.255' })).toThrow('broadcast');
    expect(() => h.panasonicValidate({ ...want, gateway: '10.2.0.1' })).toThrow('Gateway');
  });
});
describe('Panasonic address change exchange', () => {
  const camMac = [0x20, 0xc6, 0xeb, 0xef, 0x6d, 0xca];
  // Stand-in camera following the recorded exchange: announce, acknowledge a change, apply it once confirmed.
  function fakeCamera(acknowledges: boolean, silentApply = false) {
    const state = { ip: [192, 168, 1, 147], gateway: [192, 168, 1, 1], confirmed: false };
    let pending: { ip: number[]; gateway: number[] } | null = null;
    const cam = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const out = (b: number[]) => { cam.setBroadcast(true); cam.send(Buffer.from(b), 10669, '255.255.255.255'); };
    cam.on('message', (b: Buffer) => {
      const type = b.readUInt16BE(4), from = [...b.subarray(12, 22)];
      if (type === 0x0d) out([0,1,1,0x75,0,0x0e, ...camMac, ...from, ...Array(36).fill(0), ...tlv(0x20, state.ip), ...tlv(0x21,[255,255,255,0]), ...tlv(0x22, state.gateway),
        ...tlv(0x23,[0,0,0,0,0,0,0,0]), ...tlv(0x25,[0,80]), ...tlv(0xa6,[0x92]), ...tlv(0xa7,text('AW-UE100',16)), ...tlv(0xa8,text('CAM:UE100',16)), 0xff,0xff,0,0]);
      if (type === 2 && acknowledges && [...b.subarray(6, 12)].join() === camMac.join()) {
        const sum = ([...b.subarray(0, -2)].reduce((a, x) => a + x, 0) + 1) & 0xffff;
        if (sum !== b.readUInt16BE(b.length - 2)) return;
        pending = { ip: [...b.subarray(62, 66)], gateway: [...b.subarray(78, 82)] };
        out([...b.subarray(0, 2), 0, 0, 0, 3, ...b.subarray(6, 48), 0xff, 0xff, 0, 0]);
      }
      if (type === 2 && silentApply && [...b.subarray(6, 12)].join() === camMac.join()) Object.assign(state, { ip: [...b.subarray(62, 66)], gateway: [...b.subarray(78, 82)] });
      if (type === 4 && pending) { Object.assign(state, pending, { confirmed: true }); pending = null; }
    });
    return { state, close: () => cam.close(), ready: new Promise<void>(r => cam.bind(10670, () => r())) };
  }
  const want = { mac: '20:C6:EB:EF:6D:CA', ip: '192.168.10.20', cidr: 24, gateway: '192.168.10.1', dns1: '0.0.0.0', dns2: '0.0.0.0', port: 80 };
  it('changes the camera’s address and confirms the camera reports the new one', async () => {
    const cam = fakeCamera(true); await cam.ready;
    try {
      expect(await h.panasonicApply(want)).toMatchObject({ acknowledged: true, verified: true, previous: '192.168.1.147', ip: '192.168.10.20' });
      expect(cam.state).toMatchObject({ ip: [192, 168, 10, 20], gateway: [192, 168, 10, 1], confirmed: true });
    } finally { cam.close(); }
  }, 20000);
  it('reports a failure when the camera does not confirm', async () => {
    const cam = fakeCamera(false); await cam.ready;
    try {
      const failure = await h.panasonicApply(want).catch((e: Error & { details?: string }) => e);
      expect(failure.message).toContain('did not accept the change and still reports 192.168.1.147');
      expect(failure.details).toContain('camera kept its settings');
      expect(cam.state.ip).toEqual([192, 168, 1, 147]);
    } finally { cam.close(); }
  }, 20000);
  it('reports success when the camera applies the change without acknowledging it', async () => {
    const cam = fakeCamera(false, true); await cam.ready;
    try {
      expect(await h.panasonicApply(want)).toMatchObject({ acknowledged: false, verified: true, ip: '192.168.10.20' });
    } finally { cam.close(); }
  }, 20000);
  it('sends nothing when the camera cannot be found first', async () => {
    await expect(h.panasonicApply(want)).rejects.toThrow('nothing was sent');
  }, 20000);
});
