(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.ComposeFlexBoxEngine = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const EPSILON = 1e-6;

    const PALETTE = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#0ea5e9'];

    const DEVICES = {
        pixel10pro: { w: 412, h: 892, name: 'Pixel 10 Pro' },
        pixel10fold: { w: 844, h: 800, name: 'Pixel 10 Fold' },
        tabs11ultra: { w: 1280, h: 800, name: 'Tab S11 Ultra' }
    };

    const PRESETS = {
        default: {
            label: 'Default',
            description: '3 items totaling 380dp fit inside the 412dp screen with 32dp to spare—no shrinking needed.',
            device: 'pixel10pro',
            direction: 'Row',
            wrap: 'NoWrap',
            justifyContent: 'Start',
            alignItems: 'Start',
            items: [
                { id: '1', baseW: 120, baseH: 80, minW: 0, minH: 0, grow: 0, shrink: 1, color: PALETTE[0] },
                { id: '2', baseW: 100, baseH: 140, minW: 0, minH: 0, grow: 0, shrink: 1, color: PALETTE[1] },
                { id: '3', baseW: 160, baseH: 100, minW: 0, minH: 0, grow: 0, shrink: 1, color: PALETTE[2] }
            ]
        },
        'shrink-zero': {
            label: 'Collapse to 0dp',
            description: 'No min widths (0dp): Item 1 (shrink = 0) stays rigid at 240dp, while Item 3 (shrink = 5) collapses to 0dp and shifts the remaining squeeze to Item 2.',
            device: 'pixel10pro',
            direction: 'Row',
            wrap: 'NoWrap',
            justifyContent: 'Start',
            alignItems: 'Start',
            items: [
                { id: '1', baseW: 240, baseH: 100, minW: 0, minH: 0, grow: 0, shrink: 0, color: PALETTE[0] },
                { id: '2', baseW: 240, baseH: 120, minW: 0, minH: 0, grow: 0, shrink: 1, color: PALETTE[1] },
                { id: '3', baseW: 160, baseH: 100, minW: 0, minH: 0, grow: 0, shrink: 5, color: PALETTE[2] }
            ]
        },
        'shrink-min': {
            label: 'Freeze at Min Width',
            description: 'Equal shrink = 1: Item 1 hits its 180dp min width and stops shrinking, forcing Items 2 & 3 to absorb the extra deficit to fit 412dp.',
            device: 'pixel10pro',
            direction: 'Row',
            wrap: 'NoWrap',
            justifyContent: 'Start',
            alignItems: 'Start',
            items: [
                { id: '1', baseW: 220, baseH: 100, minW: 180, minH: 0, grow: 0, shrink: 1, color: PALETTE[0] },
                { id: '2', baseW: 180, baseH: 120, minW: 80, minH: 0, grow: 0, shrink: 1, color: PALETTE[1] },
                { id: '3', baseW: 160, baseH: 100, minW: 0, minH: 0, grow: 0, shrink: 1, color: PALETTE[2] }
            ]
        },
        'shrink-overflow': {
            label: 'Overflow Past Min Widths',
            description: 'All 3 items hit their 160dp min width (480dp total > 412dp screen), so shrinking stops and the row overflows by 68dp.',
            device: 'pixel10pro',
            direction: 'Row',
            wrap: 'NoWrap',
            justifyContent: 'Start',
            alignItems: 'Start',
            items: [
                { id: '1', baseW: 200, baseH: 100, minW: 160, minH: 0, grow: 0, shrink: 1, color: PALETTE[0] },
                { id: '2', baseW: 200, baseH: 120, minW: 160, minH: 0, grow: 0, shrink: 1, color: PALETTE[1] },
                { id: '3', baseW: 200, baseH: 100, minW: 160, minH: 0, grow: 0, shrink: 1, color: PALETTE[2] }
            ]
        }
    };

    function sanitizeNumber(value, minValue) {
        const num = Number(value);
        if (!Number.isFinite(num)) return minValue;
        return Math.max(minValue, num);
    }

    function clonePresetItems(presetKey) {
        const preset = PRESETS[presetKey] || PRESETS.default;
        return preset.items.map((item) => ({ ...item }));
    }

    /**
     * Resolve flexible main-axis lengths for a single flex line following
     * Jetpack Compose FlexBox / CSS Flexbox semantics:
     * - If basis < min, min takes precedence (effectiveBasis = max(basis, min)).
     * - Grow distributes positive free space proportionally by grow weight.
     * - Shrink distributes negative free space proportionally by scaled shrink
     *   factor (effectiveBasis * shrink), iteratively freezing any item that
     *   hits its minMain floor (or 0dp) and redistributing the remaining
     *   deficit to unfrozen siblings.
     */
    function resolveLineFlexibleLengths(lineItems, mainDim) {
        const sumHypothetical = lineItems.reduce((sum, entry) => sum + entry.effectiveBasis, 0);
        const initialFreeSpace = mainDim - sumHypothetical;

        // Initialize every item to its effective basis (which already respects minMain)
        lineItems.forEach((entry) => {
            entry.actualMainSize = entry.effectiveBasis;
            entry.frozen = false;
            entry.clampedAtMin = false;
            entry.collapsedToZero = false;
        });

        if (Math.abs(initialFreeSpace) <= EPSILON) {
            lineItems.forEach((entry) => {
                entry.frozen = true;
                entry.shrinkDelta = 0;
            });
            return;
        }

        const isGrowing = initialFreeSpace > 0;

        // Step 1: Freeze inflexible items
        lineItems.forEach((entry) => {
            if (isGrowing) {
                if (entry.grow <= 0) {
                    entry.frozen = true;
                }
            } else {
                if (entry.shrink <= 0) {
                    entry.frozen = true;
                } else if (entry.effectiveBasis <= entry.minMain + EPSILON) {
                    entry.actualMainSize = entry.minMain;
                    entry.frozen = true;
                    if (entry.minMain > 0) {
                        entry.clampedAtMin = true;
                    } else if (entry.actualMainSize <= EPSILON) {
                        entry.collapsedToZero = true;
                    }
                }
            }
        });

        // Step 2: Iterative freeze-and-redistribute loop
        const maxIterations = lineItems.length + 1;
        for (let iter = 0; iter < maxIterations; iter++) {
            const unfrozen = lineItems.filter((entry) => !entry.frozen);
            if (unfrozen.length === 0) break;

            const usedSpace = lineItems.reduce(
                (sum, entry) => sum + (entry.frozen ? entry.actualMainSize : entry.effectiveBasis),
                0
            );
            const remainingSpace = mainDim - usedSpace;

            if (isGrowing) {
                if (remainingSpace <= EPSILON) {
                    unfrozen.forEach((entry) => {
                        entry.actualMainSize = entry.effectiveBasis;
                        entry.frozen = true;
                    });
                    break;
                }

                const totalGrow = unfrozen.reduce((sum, entry) => sum + entry.grow, 0);
                if (totalGrow <= EPSILON) {
                    unfrozen.forEach((entry) => {
                        entry.frozen = true;
                    });
                    break;
                }

                unfrozen.forEach((entry) => {
                    entry.actualMainSize = entry.effectiveBasis + (entry.grow / totalGrow) * remainingSpace;
                    entry.frozen = true;
                });
                break;
            } else {
                // Shrinking (deficit)
                if (remainingSpace >= -EPSILON) {
                    unfrozen.forEach((entry) => {
                        entry.actualMainSize = entry.effectiveBasis;
                        entry.frozen = true;
                    });
                    break;
                }

                const totalScaledShrink = unfrozen.reduce(
                    (sum, entry) => sum + entry.effectiveBasis * entry.shrink,
                    0
                );
                const totalRawShrink = unfrozen.reduce((sum, entry) => sum + entry.shrink, 0);

                if (totalRawShrink <= EPSILON) {
                    unfrozen.forEach((entry) => {
                        entry.frozen = true;
                    });
                    break;
                }

                const violators = [];

                unfrozen.forEach((entry) => {
                    const weight =
                        totalScaledShrink > EPSILON
                            ? (entry.effectiveBasis * entry.shrink) / totalScaledShrink
                            : entry.shrink / totalRawShrink;
                    const candidate = entry.effectiveBasis + weight * remainingSpace;

                    if (candidate <= entry.minMain + EPSILON) {
                        entry.actualMainSize = entry.minMain;
                        violators.push(entry);
                    } else {
                        entry.actualMainSize = candidate;
                    }
                });

                if (violators.length === 0) {
                    unfrozen.forEach((entry) => {
                        entry.frozen = true;
                    });
                    break;
                }

                // Freeze only items that hit their minimum floor and redistribute the leftover deficit
                violators.forEach((entry) => {
                    entry.frozen = true;
                    if (entry.minMain > 0) {
                        entry.clampedAtMin = true;
                    } else {
                        entry.collapsedToZero = true;
                    }
                });
            }
        }

        // Finalize per-item deltas and clean up near-zero floating point artifacts
        lineItems.forEach((entry) => {
            if (Math.abs(entry.actualMainSize) < EPSILON) {
                entry.actualMainSize = 0;
            }
            if (entry.minMain === 0 && entry.actualMainSize <= EPSILON && entry.effectiveBasis > EPSILON) {
                entry.collapsedToZero = true;
            }
            entry.shrinkDelta = entry.actualMainSize - entry.baseMain;
            entry.effectiveDelta = entry.actualMainSize - entry.effectiveBasis;
        });
    }

    /**
     * Pure layout computation for Compose FlexBox.
     */
    function computeFlexLayout({
        screenW,
        screenH,
        direction = 'Row',
        wrapMode = 'NoWrap',
        justify = 'Start',
        align = 'Start',
        items = []
    }) {
        const isRow = direction.includes('Row');
        const isMainReverse = direction.includes('Reverse');
        const isWrap = wrapMode !== 'NoWrap';
        const isWrapReverse = wrapMode === 'WrapReverse';

        const mainDim = isRow ? screenW : screenH;
        const crossDim = isRow ? screenH : screenW;

        const lines = [];
        let currentLine = { items: [], baseMainSum: 0, effectiveBaseMainSum: 0, crossSize: 0 };

        // 1. Collect items into flex lines using effective hypothetical main size
        items.forEach((item) => {
            const baseW = sanitizeNumber(item.baseW, 0);
            const baseH = sanitizeNumber(item.baseH, 0);
            const minW = sanitizeNumber(item.minW, 0);
            const minH = sanitizeNumber(item.minH, 0);
            const grow = sanitizeNumber(item.grow, 0);
            const shrink = sanitizeNumber(item.shrink, 0);

            const baseMain = isRow ? baseW : baseH;
            const minMain = isRow ? minW : minH;
            const baseCross = isRow ? baseH : baseW;
            const minCross = isRow ? minH : minW;

            const effectiveBasis = Math.max(baseMain, minMain);
            const itemCrossSize = Math.max(baseCross, minCross);
            const minExpandedMain = minMain > baseMain + EPSILON;

            if (
                isWrap &&
                currentLine.items.length > 0 &&
                currentLine.effectiveBaseMainSum + effectiveBasis > mainDim + EPSILON
            ) {
                lines.push(currentLine);
                currentLine = { items: [], baseMainSum: 0, effectiveBaseMainSum: 0, crossSize: 0 };
            }

            currentLine.items.push({
                item,
                baseMain,
                minMain,
                effectiveBasis,
                minExpandedMain,
                baseCross,
                minCross,
                itemCrossSize,
                grow,
                shrink,
                actualMainSize: effectiveBasis,
                clampedAtMin: false,
                collapsedToZero: false,
                shrinkDelta: 0,
                effectiveDelta: 0
            });

            currentLine.baseMainSum += baseMain;
            currentLine.effectiveBaseMainSum += effectiveBasis;
            currentLine.crossSize = Math.max(currentLine.crossSize, itemCrossSize);
        });

        if (currentLine.items.length > 0) {
            lines.push(currentLine);
        }

        let currentCrossPos = 0;
        lines.forEach((line) => {
            line.crossPos = currentCrossPos;
            currentCrossPos += line.crossSize;
        });

        const itemPlacements = new Map();
        let maxLineOverflow = 0;
        let maxLineActualMainSize = 0;

        // 2. Resolve flexible lengths & compute item coordinates per line
        lines.forEach((line) => {
            resolveLineFlexibleLengths(line.items, mainDim);

            const finalLineMainSize = line.items.reduce((sum, entry) => sum + entry.actualMainSize, 0);
            const finalRemainingSpace = mainDim - finalLineMainSize;
            const lineOverflow = Math.max(0, finalLineMainSize - mainDim);

            line.finalMainSize = finalLineMainSize;
            line.remainingSpace = finalRemainingSpace;
            line.overflow = lineOverflow;

            maxLineOverflow = Math.max(maxLineOverflow, lineOverflow);
            maxLineActualMainSize = Math.max(maxLineActualMainSize, finalLineMainSize);

            let startPos = 0;
            let gap = 0;
            const n = line.items.length;

            if (finalRemainingSpace >= 0) {
                if (justify === 'Start') {
                    startPos = 0;
                } else if (justify === 'End') {
                    startPos = finalRemainingSpace;
                } else if (justify === 'Center') {
                    startPos = finalRemainingSpace / 2;
                } else if (justify === 'SpaceBetween') {
                    gap = n > 1 ? finalRemainingSpace / (n - 1) : 0;
                } else if (justify === 'SpaceAround') {
                    gap = n > 0 ? finalRemainingSpace / n : 0;
                    startPos = gap / 2;
                } else if (justify === 'SpaceEvenly') {
                    gap = finalRemainingSpace / (n + 1);
                    startPos = gap;
                }
            } else {
                // Overflow fallback matches Flexbox spec: never produce negative inter-item gaps
                gap = 0;
                if (justify === 'End') {
                    startPos = finalRemainingSpace;
                } else if (justify === 'Center' || justify === 'SpaceAround' || justify === 'SpaceEvenly') {
                    startPos = finalRemainingSpace / 2;
                } else {
                    // Start and SpaceBetween overflow off the main-end edge
                    startPos = 0;
                }
            }

            let currentMainPos = startPos;

            line.items.forEach((entry) => {
                const { item, actualMainSize, itemCrossSize } = entry;
                let crossPos = line.crossPos;
                let actualCrossSize = itemCrossSize;

                if (align === 'End') {
                    crossPos += line.crossSize - itemCrossSize;
                } else if (align === 'Center') {
                    crossPos += (line.crossSize - itemCrossSize) / 2;
                } else if (align === 'Stretch') {
                    actualCrossSize = line.crossSize;
                }

                let targetX = isRow ? currentMainPos : crossPos;
                let targetY = isRow ? crossPos : currentMainPos;
                let targetW = isRow ? actualMainSize : actualCrossSize;
                let targetH = isRow ? actualCrossSize : actualMainSize;

                if (isMainReverse && isRow) {
                    targetX = mainDim - currentMainPos - targetW;
                } else if (isMainReverse && !isRow) {
                    targetY = mainDim - currentMainPos - targetH;
                }

                if (isWrapReverse && isRow) {
                    targetY = crossDim - crossPos - targetH;
                } else if (isWrapReverse && !isRow) {
                    targetX = crossDim - crossPos - targetW;
                }

                const overflowsContainer =
                    targetX < -EPSILON ||
                    targetY < -EPSILON ||
                    targetX + targetW > screenW + EPSILON ||
                    targetY + targetH > screenH + EPSILON;

                const placement = {
                    id: item.id,
                    x: targetX,
                    y: targetY,
                    w: targetW,
                    h: targetH,
                    baseMain: entry.baseMain,
                    minMain: entry.minMain,
                    effectiveBasis: entry.effectiveBasis,
                    actualMainSize,
                    shrinkDelta: entry.shrinkDelta,
                    effectiveDelta: entry.effectiveDelta,
                    clampedAtMin: entry.clampedAtMin,
                    collapsedToZero: entry.collapsedToZero,
                    minExpandedMain: entry.minExpandedMain,
                    overflowsContainer
                };

                entry.placement = placement;
                itemPlacements.set(item.id, placement);

                currentMainPos += actualMainSize + gap;
            });
        });

        const totalBasisMainSize = items.reduce(
            (sum, item) => sum + sanitizeNumber(isRow ? item.baseW : item.baseH, 0),
            0
        );
        const totalMinMainSize = items.reduce(
            (sum, item) => sum + sanitizeNumber(isRow ? item.minW : item.minH, 0),
            0
        );

        return {
            isRow,
            mainDim,
            crossDim,
            lines,
            placements: itemPlacements,
            totalBasisMainSize,
            totalMinMainSize,
            maxLineActualMainSize,
            maxLineOverflow
        };
    }

    /**
     * Formats an unobtrusive basis-vs-actual readout for an item card header.
     */
    function formatItemSizeSummary(placement) {
        if (!placement) return { text: '', state: 'neutral' };

        const base = Math.round(placement.baseMain);
        const actual = Math.round(placement.actualMainSize);
        const diff = actual - base;

        if (placement.collapsedToZero) {
            return { text: `${base} → 0dp`, state: 'zero' };
        }
        if (placement.clampedAtMin) {
            return { text: `${base} → ${actual}dp · min`, state: 'min' };
        }
        if (placement.minExpandedMain && Math.abs(actual - Math.round(placement.minMain)) <= 0) {
            return { text: `${base} → ${actual}dp · min`, state: 'min' };
        }
        if (diff < 0) {
            return { text: `${base} → ${actual}dp (${diff})`, state: 'shrunk' };
        }
        if (diff > 0) {
            return { text: `${base} → ${actual}dp (+${diff})`, state: 'grown' };
        }
        return { text: `${actual}dp`, state: 'neutral' };
    }

    /**
     * Generates clean Jetpack Compose FlexBox Kotlin code (Compose 1.13+ stable API).
     * Returns both plain text and syntax-highlighted HTML.
     */
    function generateKotlinCode({
        direction = 'Row',
        wrapMode = 'NoWrap',
        justify = 'Start',
        align = 'Start',
        items = []
    }) {
        const isRow = direction.includes('Row');

        const plainConfig = [];
        const htmlConfig = [];

        if (direction !== 'Row') {
            plainConfig.push(`        direction(FlexDirection.${direction})`);
            htmlConfig.push(`        direction(<span class="type">FlexDirection</span>.<span class="property">${direction}</span>)`);
        }
        if (wrapMode !== 'NoWrap') {
            plainConfig.push(`        wrap(FlexWrap.${wrapMode})`);
            htmlConfig.push(`        wrap(<span class="type">FlexWrap</span>.<span class="property">${wrapMode}</span>)`);
        }
        if (justify !== 'Start') {
            plainConfig.push(`        justifyContent(FlexJustifyContent.${justify})`);
            htmlConfig.push(`        justifyContent(<span class="type">FlexJustifyContent</span>.<span class="property">${justify}</span>)`);
        }
        if (align !== 'Start') {
            plainConfig.push(`        alignItems(FlexAlignItems.${align})`);
            htmlConfig.push(`        alignItems(<span class="type">FlexAlignItems</span>.<span class="property">${align}</span>)`);
        }

        let plain = '';
        let html = '';

        if (plainConfig.length > 0) {
            plain += `FlexBox(\n    config = {\n${plainConfig.join('\n')}\n    }\n) {\n`;
            html += `<span class="type">FlexBox</span>(\n    config = {\n${htmlConfig.join('\n')}\n    }\n) {\n`;
        } else {
            plain += `FlexBox {\n`;
            html += `<span class="type">FlexBox</span> {\n`;
        }

        items.forEach((item) => {
            const baseW = sanitizeNumber(item.baseW, 0);
            const baseH = sanitizeNumber(item.baseH, 0);
            const minW = sanitizeNumber(item.minW, 0);
            const minH = sanitizeNumber(item.minH, 0);
            const grow = sanitizeNumber(item.grow, 0);
            const shrink = sanitizeNumber(item.shrink, 0);

            const basisVal = isRow ? baseW : baseH;
            const crossMethod = isRow ? 'height' : 'width';
            const crossVal = isRow ? baseH : baseW;
            const hexColor = item.color.replace('#', '0xFF');

            const plainFlex = [`basis(${basisVal}.dp)`];
            const htmlFlex = [`basis(<span class="number">${basisVal}</span>.dp)`];

            if (grow > 0) {
                plainFlex.push(`grow(${grow}f)`);
                htmlFlex.push(`grow(<span class="number">${grow}</span>f)`);
            }
            if (shrink !== 1) {
                plainFlex.push(`shrink(${shrink}f)`);
                htmlFlex.push(`shrink(<span class="number">${shrink}</span>f)`);
            }

            // Min-size modifier (omitted when both minW and minH are 0)
            let plainMinLine = '';
            let htmlMinLine = '';
            if (minW > 0 && minH > 0) {
                plainMinLine = `            .sizeIn(minWidth = ${minW}.dp, minHeight = ${minH}.dp)\n`;
                htmlMinLine = `            .sizeIn(minWidth = <span class="number">${minW}</span>.dp, minHeight = <span class="number">${minH}</span>.dp)\n`;
            } else if (minW > 0) {
                plainMinLine = `            .widthIn(min = ${minW}.dp)\n`;
                htmlMinLine = `            .widthIn(min = <span class="number">${minW}</span>.dp)\n`;
            } else if (minH > 0) {
                plainMinLine = `            .heightIn(min = ${minH}.dp)\n`;
                htmlMinLine = `            .heightIn(min = <span class="number">${minH}</span>.dp)\n`;
            }

            plain += `    Box(\n`;
            plain += `        modifier = Modifier\n`;
            plain += `            .flex { ${plainFlex.join('; ')} }\n`;
            plain += plainMinLine;
            plain += `            .${crossMethod}(${crossVal}.dp)\n`;
            plain += `            .background(Color(${hexColor}))\n`;
            plain += `    ) { /* Item ${item.id} Content */ }\n`;

            html += `    <span class="type">Box</span>(\n`;
            html += `        modifier = <span class="type">Modifier</span>\n`;
            html += `            .flex { ${htmlFlex.join('; ')} }\n`;
            html += htmlMinLine;
            html += `            .${crossMethod}(<span class="number">${crossVal}</span>.dp)\n`;
            html += `            .background(<span class="type">Color</span>(${hexColor}))\n`;
            html += `    ) { /* Item ${item.id} Content */ }\n`;
        });

        plain += `}`;
        html += `}`;

        return { plain, html };
    }

    return {
        EPSILON,
        PALETTE,
        DEVICES,
        PRESETS,
        clonePresetItems,
        resolveLineFlexibleLengths,
        computeFlexLayout,
        formatItemSizeSummary,
        generateKotlinCode
    };
});
