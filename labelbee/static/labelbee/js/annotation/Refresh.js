/*
 * Refresh: the explicit calls that bring the views up to date after a change (refactor slice 6, ADR 0009 section 0).
 * A controller or a writer calls the one that says what changed, where the change is requested; a view never calls it.
 * A call says what changed; a step is one view to bring up to date, a function of the page passed in by the bridge (this module
 * does not know them). A call runs the steps that depend on its change, in a fixed order: derived data, overlay, panels, form, zoom.
 *   update()          soft: a field of an observation changed           = chrono, overlayUpdate, form, zoom
 *   rebuild()         hard: an observation appeared, went or changed id = chrono, overlayRebuild, selectionPanels, zoom
 *   frame()           VideoControl has a new current frame              = hash, frameFields, selectionFrame, overlayRebuild, selectionPanels, frameChanged
 *   overlayRebuild()  the boxes or the picture changed                  = overlayRebuild, selectionPanels
 *   timeBase()        the start time or the real FPS changed            = timeAxis, frameFields
 *   waiting()         a requested frame is late, or has come            = frameFields
 * and the single-step calls notes (the notes of the events file, after a load), regionControls, chrono, chronoHeight, overlayUpdate,
 * form, zoom, selection (the panels and the zoom that show `selection`, ADR 0009 section 0b: it reads the model, it never writes it).
 * A call made while a refresh runs is an error and is dropped (no loop). `audit(events)` is a development check: it records
 * the store writes that no refresh call followed (`unrefreshed`), it never refreshes.
 */
import { timedRefresh, logError } from '../core/Notifier.js';

export class Refresh {
  #steps;
  #running = false;
  #count = 0; // number of refresh calls so far, to see if one followed a write
  #detach = null;
  unrefreshed = []; // the events heard by the audit with no refresh call before the end of the task

  /** @param {{notes, timeAxis, regionControls, chrono, chronoHeight, overlayRebuild, overlayUpdate, selectionPanels, form, zoom, hash,
   *   frameFields, selectionFrame, frameChanged, selection}} steps functions of the page */
  constructor(steps) {
    this.#steps = steps;
  }

  /** True while a refresh runs: a handler of an event the refresh itself fires (fabric `object:deselected`) can skip its own refresh call. */
  get running() { return this.#running; }

  #run(name, fn) {
    if (this.#running) {
      logError(`refresh.${name}: called during a refresh, dropped (a view must not refresh, nor write the store)`);
      return;
    }
    this.#running = true;
    this.#count++;
    try {
      timedRefresh('refresh', `refresh.${name}`, fn);
    } finally {
      this.#running = false;
    }
  }

  notes() { this.#run('notes', () => this.#steps.notes()); }
  timeBase() { // the start time or the real FPS changed
    this.#run('timeBase', () => {
      this.#steps.timeAxis();
      this.#steps.frameFields();
    });
  }
  waiting() { this.#run('waiting', () => this.#steps.frameFields()); } // the frame field shows that a requested frame is late
  regionControls() { this.#run('regionControls', () => this.#steps.regionControls()); } // ROI and exclude rects buttons
  chrono() { this.#run('chrono', () => this.#steps.chrono()); }
  chronoHeight() { this.#run('chronoHeight', () => this.#steps.chronoHeight()); } // the row height, after new tags
  overlayRebuild() {
    this.#run('overlayRebuild', () => {
      this.#steps.overlayRebuild();
      this.#steps.selectionPanels();
    });
  }
  overlayUpdate() { this.#run('overlayUpdate', () => this.#steps.overlayUpdate()); }
  form() { this.#run('form', () => this.#steps.form()); }
  zoom() { this.#run('zoom', () => this.#steps.zoom()); }
  /** VideoControl has a new current frame (its picture is ready, `getCurrentFrame()`): the views that depend on the frame */
  frame() {
    this.#run('frame', () => {
      this.#steps.hash();
      this.#steps.frameFields();
      this.#steps.selectionFrame();
      this.#steps.overlayRebuild();
      this.#steps.selectionPanels();
      this.#steps.frameChanged();
    });
  }
  /** The selection changed (`selection` model already written): shows it in the panels and the zoom. Changes no model. */
  selection() { this.#run('selection', () => this.#steps.selection()); }

  update() {
    this.#run('update', () => {
      this.#steps.chrono();
      this.#steps.overlayUpdate();
      this.#steps.form();
      this.#steps.zoom();
    });
  }
  rebuild() {
    this.#run('rebuild', () => {
      this.#steps.chrono();
      this.#steps.overlayRebuild();
      this.#steps.selectionPanels();
      this.#steps.zoom();
    });
  }

  /** Development check on `events` (subscribes once). */
  audit(events) {
    this.unaudit();
    this.#detach = events.subscribe((e) => {
      if (this.#running) {
        logError(`refresh: the store was written during a refresh (${e && e.op})`);
        this.unrefreshed.push({ ...e, during: true });
        return;
      }
      const seen = this.#count;
      queueMicrotask(() => {
        if (this.#count === seen) this.unrefreshed.push(e);
      });
    });
  }
  unaudit() {
    if (this.#detach) this.#detach();
    this.#detach = null;
  }
}
