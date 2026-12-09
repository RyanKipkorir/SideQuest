import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import { colors, iconSize, iconStroke, type ColorToken } from '@/theme/tokens';

export type { IconSvgElement };

type IconProps = {
  icon: IconSvgElement;
  size?: keyof typeof iconSize | number;
  color?: ColorToken | (string & {});
  strokeWidth?: number;
};

/** The only way icons are rendered in SideQuest. HugeIcons, consistent stroke, token colours. */
export function Icon({ icon, size = 'standard', color = 'foreground', strokeWidth = iconStroke.regular }: IconProps) {
  const px = typeof size === 'number' ? size : iconSize[size];
  const resolved = color in colors ? colors[color as ColorToken] : color;
  return <HugeiconsIcon icon={icon} size={px} color={resolved} strokeWidth={strokeWidth} />;
}
