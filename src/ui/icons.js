/**
 * Crisp Inline SVG Icons (100% font-independent, zero emoji tofu on any OS/browser).
 */
export const ICONS = {
  hoe: `<svg class="ui-svg" viewBox="0 0 24 24"><path fill="#d8e2ea" d="M13.5 3.5l7 4.2-2.2 3.3-4.3-2.5L13.5 3.5z"/><path fill="#c4945e" d="M14.2 6.8l2 1.2L7.2 21l-2.1-1.3z"/></svg>`,
  scythe: `<svg class="ui-svg" viewBox="0 0 24 24"><path fill="#d8e2ea" d="M6 5c5.8-2.2 12.2.2 15 5.2-3.5-2.1-8.5-2.4-13-.8L6 5z"/><path fill="#c4945e" d="M14.5 7.5l2.2 1.2L9.5 21l-2.2-1.2z"/></svg>`,
  pickaxe: `<svg class="ui-svg" viewBox="0 0 24 24"><path fill="#9fb5c8" d="M4 8.5C7.2 4.5 13 3.5 19.5 6.8l-1.5 2.7c-4.5-2-8.7-1.5-11.5 1.3L4 8.5z"/><path fill="#c4945e" d="M11.3 6.8l2.5.4-2.2 13.8-2.5-.4z"/></svg>`,
  wheat_seed: `<svg class="ui-svg" viewBox="0 0 24 24"><path fill="#7ee07b" d="M12 20v-7c0-4 2.8-7 7-7 0 4.2-3 7-7 7"/><path fill="#52ba62" d="M12 16c0-3.5-2.5-6.2-6.5-6.2 0 3.7 2.8 6.2 6.5 6.2z"/><rect x="11" y="13" width="2" height="8" rx="1" fill="#63c769"/></svg>`,
  wheat: `<svg class="ui-svg" viewBox="0 0 24 24"><path fill="#f5cc52" d="M12 3l2.2 3.2L12 9.4 9.8 6.2zm-3.2 4.5l2.6 2-1.4 3-2.6-2zm6.4 0l1.4 3-2.6 2-1.4-3zm-6.4 5l2.6 2-1.4 3-2.6-2zm6.4 0l1.4 3-2.6 2-1.4-3z"/><rect x="11.2" y="9" width="1.6" height="12" fill="#d9a534"/></svg>`,
  stone: `<svg class="ui-svg" viewBox="0 0 24 24"><polygon fill="#9aa4ad" points="5,17 4,10 10,5 18,7 20,14 14,19"/><polygon fill="#bcc5cd" points="10,5 18,7 14,12 7,10"/></svg>`,
  iron_ore: `<svg class="ui-svg" viewBox="0 0 24 24"><polygon fill="#756d69" points="4,17 5,9 11,5 19,8 20,15 13,19"/><polygon fill="#d99a62" points="11,8 15,9 14,13 10,12"/><polygon fill="#e6b07a" points="7,12 10,14 8,16 6,15"/></svg>`,
  crystal: `<svg class="ui-svg" viewBox="0 0 24 24"><polygon fill="#5cdbf5" points="12,2 18,9 15,21 9,21 6,9"/><polygon fill="#b8f4ff" points="12,2 15,9 12,15 9,9"/></svg>`,
  stone_path: `<svg class="ui-svg" viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="6" rx="1.5" fill="#c7cdd1"/><rect x="13" y="4" width="8" height="6" rx="1.5" fill="#aeb6bc"/><rect x="3" y="12" width="11" height="7" rx="1.5" fill="#b8c0c6"/><rect x="16" y="12" width="5" height="7" rx="1.5" fill="#ccd2d6"/></svg>`,
  wooden_pier: `<svg class="ui-svg" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="3.2" rx="1" fill="#c9935b"/><rect x="3" y="10.5" width="18" height="3.2" rx="1" fill="#b37c46"/><rect x="5" y="14" width="2.6" height="6" fill="#734f30"/><rect x="16.4" y="14" width="2.6" height="6" fill="#734f30"/><path fill="#5eb7d4" d="M2 19c2-1 4 1 6 0s4 1 6 0 4 1 6 0v2H2z"/></svg>`,
  shipping_bin: `<svg class="ui-svg" viewBox="0 0 24 24"><rect x="4" y="8" width="16" height="12" rx="1.5" fill="#a87344"/><rect x="3" y="5" width="18" height="3.5" rx="1" fill="#e6be58"/><rect x="9.5" y="11" width="5" height="2.4" rx="1" fill="#ffe28a"/></svg>`,
  parcel: `<svg class="ui-svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="#f2c864" stroke-width="2" stroke-dasharray="4 2"/><path fill="#6be39f" d="M7 16l4-5 3 3 3-4v6z"/></svg>`,
  seed_dice: `<svg class="ui-svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" fill="#46586e" stroke="#a6c4de" stroke-width="1.5"/><circle cx="9" cy="9" r="1.6" fill="#ffe28a"/><circle cx="15" cy="9" r="1.6" fill="#ffe28a"/><circle cx="12" cy="12" r="1.6" fill="#ffe28a"/><circle cx="9" cy="15" r="1.6" fill="#ffe28a"/><circle cx="15" cy="15" r="1.6" fill="#ffe28a"/></svg>`,
};

export function getIconSvg(id) {
  return ICONS[id] || ICONS.hoe;
}
