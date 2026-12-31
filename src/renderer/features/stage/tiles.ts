const CAPACITY = 224;
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000];

interface Picture {
  url: string;
  image: HTMLImageElement | null;
  due: boolean;
  failures: number;
}

export class PictureShelf {
  private readonly pictures = new Map<string, Picture>();

  constructor(private readonly onChange: () => void) {}

  get broken(): boolean {
    return [...this.pictures.values()].some(({ failures }) => failures > 1);
  }

  *loaded(): Iterable<[place: string, image: HTMLImageElement]> {
    for (const [place, { image }] of this.pictures) if (image) yield [place, image];
  }

  get(place: string, url: string): HTMLImageElement | null {
    const known = this.pictures.get(place);
    const picture =
      known?.url === url ? known : { url, image: known?.image ?? null, due: true, failures: 0 };
    this.pictures.delete(place);
    this.pictures.set(place, picture);
    const [oldest] = this.pictures.keys();
    if (this.pictures.size > CAPACITY && oldest !== undefined) this.pictures.delete(oldest);
    if (picture.due) this.load(picture);
    return picture.image;
  }

  private load(picture: Picture): void {
    picture.due = false;
    const image = new Image();
    image.onload = () => {
      picture.image = image;
      picture.failures = 0;
      this.onChange();
    };
    image.onerror = () => {
      const delay = RETRY_DELAYS_MS[picture.failures++];
      this.onChange();
      if (delay === undefined) return;
      setTimeout(() => {
        picture.due = true;
        this.onChange();
      }, delay);
    };
    image.src = picture.url;
  }
}
