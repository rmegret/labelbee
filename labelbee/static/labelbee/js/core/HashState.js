/*jshint esversion: 6, asi: true */
/*
 * State of the URL hash router (refactor slice 8 step 16e, ADR 0017), shared by the router (`onhashchange`, labelBee.js) and
 * core/VideoPageWiring.js, which removes `#frame=` from the hash.
 */
export const hashState = {
  lasthash: "", // last hash registered by the page, to tell whether the hash really changed
  removeHashOnFrameChange: false, // set by the router for a `#frame=` hash
  removeHashOnFrameChangeFrame: undefined, // the frame that hash asked for
};
