// Panda writes the styles the source uses into the layers that src/styles.css declares. The design
// system's own install generates the style functions.
const config = {
  plugins: {
    '@pandacss/dev/postcss': { codegen: false },
  },
};

export default config;
