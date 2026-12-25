export const BRAND = {
  name: "Legz and Co",
  shortName: "Legz",
  tagline: "Wear Your Identity",
  description:
    // TODO(owner): public shop page says Theodore, Alabama; confirm public
    // location wording before adding a city claim back.
    "Legz and Co — custom apparel & design, made to order. Wear Your Identity.",
  // Diamond-crown logo (transparent PNGs in client/public)
  logoDark: "/legz-co-logo-dark.png", // for dark backgrounds
  logoLight: "/legz-co-logo-light.png", // for light backgrounds
  // Premium diamond-crown palette (matches the logo)
  colors: {
    black: "#0a0908",
    charcoal: "#171512",
    gold: "#d4af37",
    goldBright: "#f6e27a",
    goldDeep: "#8a6420",
    offWhite: "#f5efe2",
  },
} as const;
