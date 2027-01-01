// The 18-bone skeleton every character shares. This list IS the contract with the art: same names, same order.
export const BONES = ['pelvis','spine','chest','neck','head','jaw','uarmL','farmL','handL','uarmR','farmR','handR','thighL','shinL','footL','thighR','shinR','footR'];
export const NB = 18, B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const PARENT = [-1, 0, 1, 2, 3, 4, 2, 6, 7, 2, 9, 10, 0, 12, 13, 0, 15, 16];
