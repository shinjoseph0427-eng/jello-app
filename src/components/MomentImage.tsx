import { Image, type ImageProps } from 'expo-image';

type Props = Omit<ImageProps, 'source'> & {
  path: string;
  uri: string;
  priority?: 'low' | 'normal' | 'high';
};

export function MomentImage({ path, uri, priority = 'normal', ...props }: Props) {
  return <Image
    {...props}
    source={{ uri, cacheKey: `jello-photo:${path}` }}
    recyclingKey={path}
    cachePolicy="memory-disk"
    priority={priority}
    transition={0}
  />;
}
