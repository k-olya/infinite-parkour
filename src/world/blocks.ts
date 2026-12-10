/**
 * Block registry: block id -> face textures / material properties.
 */
import type { TileName } from './atlas';

export interface BlockDef {
  name: string;
  solid: boolean;
  /** 0 = lit normally, 1 = emissive (glowstone), 2 = animated emissive (lava). */
  glow: 0 | 1 | 2;
  top: TileName;
  bottom: TileName;
  side: TileName;
}

export const B = {
  air: 0,
  grass: 1,
  dirt: 2,
  stone: 3,
  sand: 4,
  sandstone: 5,
  snow: 6,
  ice: 7,
  log: 8,
  leaves: 9,
  cactus: 10,
  planks: 11,
  stonebrick: 12,
  netherrack: 13,
  glowstone: 14,
  lava: 15,
  concreteWhite: 16,
  concreteYellow: 17,
  concreteBlue: 18,
  concreteRed: 19,
  concreteLime: 20,
} as const;

function def(
  name: string,
  top: TileName,
  bottom: TileName,
  side: TileName,
  glow: 0 | 1 | 2 = 0,
): BlockDef {
  return { name, solid: true, glow, top, bottom, side };
}

/** Indexed by block id (0 = air). */
export const BLOCKS: BlockDef[] = [
  { name: 'air', solid: false, glow: 0, top: 'stone', bottom: 'stone', side: 'stone' },
  def('grass', 'grass_top', 'dirt', 'grass_side'),
  def('dirt', 'dirt', 'dirt', 'dirt'),
  def('stone', 'stone', 'stone', 'stone'),
  def('sand', 'sand', 'sand', 'sand'),
  def('sandstone', 'sandstone', 'sandstone', 'sandstone'),
  def('snow', 'snow', 'snow', 'snow'),
  def('ice', 'ice', 'ice', 'ice'),
  def('log', 'log_top', 'log_top', 'log_side'),
  def('leaves', 'leaves', 'leaves', 'leaves'),
  def('cactus', 'cactus_top', 'cactus_top', 'cactus_side'),
  def('planks', 'planks', 'planks', 'planks'),
  def('stonebrick', 'stonebrick', 'stonebrick', 'stonebrick'),
  def('netherrack', 'netherrack', 'netherrack', 'netherrack'),
  def('glowstone', 'glowstone', 'glowstone', 'glowstone', 1),
  def('lava', 'lava', 'lava', 'lava', 2),
  def('concrete_white', 'concrete_white', 'concrete_white', 'concrete_white'),
  def('concrete_yellow', 'concrete_yellow', 'concrete_yellow', 'concrete_yellow'),
  def('concrete_blue', 'concrete_blue', 'concrete_blue', 'concrete_blue'),
  def('concrete_red', 'concrete_red', 'concrete_red', 'concrete_red'),
  def('concrete_lime', 'concrete_lime', 'concrete_lime', 'concrete_lime'),
];
