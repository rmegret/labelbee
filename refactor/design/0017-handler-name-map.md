# Handler name map (ADR 0017, step 16h)

Names used by the inline `on*=` handlers, grouped by area. One commit per namespace. Only the page-facing name changes:
the functions keep their names as module exports (modules and golden tests are unaffected), and each namespace is an
object that lists them. None of the 64 functions uses `this`.

Only the root of a name is looked up in a handler's scope (element, form, document, then `window`), so a root must not
be a property of an element or of the document (test_w2). That excludes `files` (`input.files`), hence `fileIO`, and `form`.

| Root | Where assembled |
|---|---|
| `chrono.<group>` | exported by the owning chrono module, set on the instance by the `Chronogram` constructor |
| `labelForm` (existing) | `form/Form.js` |
| `editor`, `fileIO`, `page` (new) | `labelbeeBridge.js` (their functions come from several modules, or from the entry) |

| Namespace | Member = former global |
|---|---|
| `chrono.nav` (8) | `gotoFirstEvent`, `gotoLastEvent`, `gotoNextEvent`, `gotoPreviousEvent`; `gotoNextID` = `onClickNextID`; `gotoPrevID` = `onClickPrevID`; `toggleAutoEvent` = `onAutoEventButtonClick`; `setSeekMode` = `eventSeekModeClicked` |
| `chrono.trackWindow` (5) | `onChanged` = `onTrackWindowChanged`; `set` = `setTrackWindow`; `scale` = `scaleTrackWindow`; `shift` = `shiftTrackWindow`; `toggleFollow` = `onClickFocusTrackWindow` |
| `chrono.view` (4) | `scale` = `scaleTimeDomain`; `shift` = `shiftTimeDomain`; `focusVideo` = `onClickFocusVideo`; `adjustSize` = `chronoAdjust` |
| `chrono.roi` (3) | `toggle` = `onClickROI`; `setFromVideo` = `updateROIFromVideo`; `onTextChanged` = `onROITextChanged` |
| `chrono.excludeRects` (5) | `toggle` = `onClickExcludeRects`; `add` = `onClickExcludeRectAdd`; `remove` = `onClickExcludeRectDelete`; `selectNext` = `onClickExcludeRectNext`; `openParams` = `onClickExcludeRectParams` |
| `chrono.display` (5) | `toggleParts` = `onToggleButton_showPartsOnChrono`; `toggleEvents` = `onToggleButton_showIndividualEvents`; `toggleSpans` = `onToggleButton_showSpans`; `onChanged` = `onChronoParametersChanged`; `onMousewheelToggled` = `onMousewheelModeToggled` |
| `chrono.idFilter` (8) | `restrictFromSelection` = `restrictIDFromSelection`; `restrictFromWindow` = `restrictIDFromWindow`; `toggleRestrict` = `click_restrictID`; `onRestrictChanged` = `onRestrictIDChanged`; `toggleExclude` = `click_excludeID`; `onExcludeChanged` = `onExcludeIDChanged`; `toggleHideInvalid` = `click_hideInvalid`; `toggleHideFlowers` = `click_hideFlowers` |
| `chrono.tags` (3) | `setHammingFilter` = `chronoFilter`; `onParamsChanged` = `onTagsParametersChanged`; `cleanObsoleteEvents` = `cleanObsoleteEventsCB` |
| `labelForm` (+5, `update` stays) | `onSelectID` = `onSelectIDChanged`; `onLabelToggled`; `updateStatistics` = `updateAnnotationStatistics`; `resetAngle` = `onClickResetAngle`; `angleFromTag` = `onClickAngleFromTag` |
| `editor` (7) | `newRectForCurrentTag`; `deleteSelected`; `undo` = `undoAction`; `swapID` = `swapID_callback`; `modifySpan` = `modifyCurrentObsSpan`; `onIDKey` = `onKeyDown_IDEdit`; `onNewIDKey` = `onKeyDown_NewIDEdit` |
| `fileIO` (9) | `saveEventsToFile`, `saveEventsToCSV`, `saveEventsToBBoxes`, `saveTagsToFile`, `eraseEvents`, `eraseTags`; `saveEventsToServer` = `eventsToServer`; `loadTracksFromURI` = `clickLoadTracksCSVFromServer`; `loadTaggedTracksFromURI` = `clickLoadTracksTaggedCSVFromServer` |
| `page` (2) | `init`; `toggleFullScreen` |

(Step 16j removed `page.init`: the bridge sets `window.onload` itself.)

Not renamed: the 12 handler objects (`overlay`, `chrono`, `videoControl`, ...) and the `Chronogram` methods the handlers
already call; `toggleHidden`, then defined by an inline page script, became `page.toggleHidden` in step 16j (`layout/ShowHide.js`). Found by test_w1 and kept as it is:
`videoCache.onVideoCacheParamsChanged` (`labelbee_page.html`, field "videoCacheSize") names a console debug global that
the page does not define.
