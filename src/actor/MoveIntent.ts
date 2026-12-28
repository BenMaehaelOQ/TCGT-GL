/**
 * Frame input for FighterBody — pure data, no Three/input deps.
 * Player builds this from InputMap + camera; AI will build from policy.
 */
export interface MoveIntent {
  /** World-space horizontal wish (typically unit or zero). */
  wishX: number;
  wishZ: number;
  /**
   * One-shot jump arm this frame (player key edge / AI jump pulse).
   * Body arms a short buffer — same contract as dodgePressed.
   */
  jumpPressed: boolean;
  crouchHeld: boolean;
  sprintHeld: boolean;
  /** Dodge request this frame (player double-tap / AI roll intent). */
  dodgePressed: boolean;
  /**
   * Preferred dodge direction; if near-zero, body uses wish then facing.
   * World XZ.
   */
  dodgeX?: number;
  dodgeZ?: number;
  /**
   * When grounded and nearly still, face this flat forward (camera for player).
   * Optional — omit to keep last facing.
   */
  idleFaceX?: number;
  idleFaceZ?: number;
}

export function emptyMoveIntent(): MoveIntent {
  return {
    wishX: 0,
    wishZ: 0,
    jumpPressed: false,
    crouchHeld: false,
    sprintHeld: false,
    dodgePressed: false,
  };
}
