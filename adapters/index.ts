import {googleTransport} from './google';
import {peerSession} from '../game/session';
import {peerjsWire} from './peerjs';
import {trysteroWire} from './trystero';
import type {Options,GameTransport} from './types';
export function createGameTransport(o:Options):GameTransport {
  switch(o.mode){case 'google':return googleTransport(o);case 'peerjs':return peerSession(o,h=>peerjsWire(o.roomId,h));case 'trystero':return peerSession(o,h=>trysteroWire(o.roomId,h));}
}
