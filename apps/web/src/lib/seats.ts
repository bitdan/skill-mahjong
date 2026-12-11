import type { RoomSnapshot, Seat } from '@skill-mahjong/shared'

export const seatNames: Record<Seat, string> = { 0: '东', 1: '南', 2: '西', 3: '北' }

export function playerName(room: RoomSnapshot, seat: Seat): string {
  return room.players.find((player) => player.seat === seat)?.nickname ?? `${seatNames[seat]}位`
}
