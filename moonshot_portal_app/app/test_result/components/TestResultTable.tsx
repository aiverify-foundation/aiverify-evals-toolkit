"use client"
import React, { useState, useEffect, useMemo, useRef } from "react"
import { ThumbsUp, ThumbsDown, ArrowUpDown, ChevronLeft, ChevronRight, ChevronDown, Search } from "lucide-react"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import TestResultSheet from "./TestResultSheet"
import { evaluationDisplayLabel } from "./evaluationDisplayHelpers"
import { getFacetedFilterCounts } from "./getFilterCounts"
import { useFeatureFlags } from "@/hooks/useFeatureFlags"
import { FeatureFlagNames } from "@/lib/featureFlags"
import type { BenchmarkRunTestPrompt } from "@/lib/api"

export interface TestResultTableRow {
    id: string
    /** benchmark_test.id when loaded from API; null for demo CSV rows. */
    test_id?: number | null
    /** benchmark_run_test_prompt.id when loaded from API; null for demo CSV rows. */
    benchmarkPromptId?: number | null
    test: string
    prompt: string
    target: string
    response: string
    /** Judge reasoning for the evaluation; "N/A" when the judge gave none. */
    reasoning: string
    evaluation: string
    score: number
    yourVerdict: "agree" | "disagree" | null
    note: string
    bundle: string
    /** True when benchmark_run_test_prompt.status is "error". */
    isPromptError?: boolean
    /** True when prompt status is running or pending (e.g. regenerating). */
    isPromptRunning?: boolean
    /** Latest per-prompt error source: "connector" or "metric". */
    errorSource?: string | null
    evaluatorInfo?: {
        model?: string
        graderLogic?: string
        falsePositiveRate?: string
    }
    graderLogic: string
    metricGraderModelName?: string | null
    metricEvaluatorPrompt?: string | null
}

interface TestResultTableProps {
    data: TestResultTableRow[]
    pageSize?: number
    onDataChange?: (id: string, updates: Partial<TestResultTableRow>) => void
    onPromptRegenerated?: (updated: BenchmarkRunTestPrompt) => void
    isBulkRegenerating?: boolean
}

export default function TestResultTable({
    data,
    pageSize = 10,
    onDataChange,
    onPromptRegenerated,
    isBulkRegenerating = false,
}: TestResultTableProps) {
    const [currentPage, setCurrentPage] = useState(1)
    const [sortColumn, setSortColumn] = useState<"evaluation" | null>("evaluation")
    const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc")
    const [sheetOpen, setSheetOpen] = useState(false)
    const [selectedRowIndex, setSelectedRowIndex] = useState(0)
    const [searchTerm, setSearchTerm] = useState("")
    // Horizontal scrollbar mirrored above the table. The table's own (bottom) scrollbar is hidden
    // via the `table-scroll-top-bar` class in globals.css; the top bar drives its scroll position.
    const tableBoxRef = useRef<HTMLDivElement>(null)
    const topScrollRef = useRef<HTMLDivElement>(null)
    const [tableContentWidth, setTableContentWidth] = useState(0)
    const [tableViewportWidth, setTableViewportWidth] = useState(0)
    const { isEnabled } = useFeatureFlags()
    const reasonColumnEnabled = isEnabled(FeatureFlagNames.AIVET_NOV2026_MOON827)
    // With the Reason column on, keep columns at a comfortable width and let the table scroll horizontally
    // instead of squeezing every column into the viewport.
    const colW = reasonColumnEnabled
        ? {
                test: "w-[80px]",
                prompt: "w-[140px]",
                text: "w-[160px]",
                response: "w-[200px]",
                evaluation: "w-[90px]",
                agreement: "w-[90px]",
                note: "w-[120px]",
                gap: "",
          }
        : {
              test: "w-[80px]",
              prompt: "w-[160px]",
              text: "w-[160px]",
              response: "w-[160px]",
              evaluation: "w-[90px]",
              agreement: "w-[90px]",
              note: "w-[120px]",
              gap: "",
          }
    const evaluationDisplayLabelById = useMemo(() => {
        const m = new Map<string, string>()
        for (const row of data) {
            m.set(
                row.id,
                evaluationDisplayLabel(row.evaluation, row.score, {
                    isPromptError: row.isPromptError,
                    isPromptRunning: row.isPromptRunning,
                    errorSource: row.errorSource,
                })
            )
        }
        return m
    }, [data])

    // Extract unique filter values from data
    const filterOptions = useMemo(() => {
        const tests = Array.from(new Set(data.map((row) => row.test).filter(Boolean))).sort((a, b) => a.localeCompare(b))
        const evaluations = Array.from(new Set(Array.from(evaluationDisplayLabelById.values()))).sort((a, b) => a.localeCompare(b))
        const yourVerdicts: (string | null)[] = ["agree", "disagree", null]
        const adjustedOptions: string[] = ["adjusted", "not adjusted"]

        return {
            tests,
            evaluations,
            yourVerdicts,
            adjustedOptions,
        }
    }, [data, evaluationDisplayLabelById])

    // Initialize filter state with all options selected
    const [filters, setFilters] = useState<{
        tests: Set<string>
        evaluations: Set<string>
        yourVerdicts: Set<string | null>
        adjusted: Set<string>
    }>(() => {
        const tests = Array.from(new Set(data.map((row) => row.test).filter(Boolean))).sort((a, b) => a.localeCompare(b))
        const evaluations = Array.from(new Set(Array.from(evaluationDisplayLabelById.values()))).sort((a, b) => a.localeCompare(b))
        
        return {
            tests: new Set(tests),
            evaluations: new Set(evaluations),
            yourVerdicts: new Set(["agree", "disagree", null]),
            adjusted: new Set(["adjusted", "not adjusted"]),
        }
    })

    // Keep user-selected filters stable when data changes.
    // Only reconcile test/evaluation options to valid values.
    useEffect(() => {
        setFilters((prev) => {
            const validTests = new Set(filterOptions.tests)
            const validEvaluations = new Set(filterOptions.evaluations)

            const nextTests = new Set(
                Array.from(prev.tests).filter((test) => validTests.has(test))
            )
            const nextEvaluations = new Set(
                Array.from(prev.evaluations).filter((evaluation) => validEvaluations.has(evaluation))
            )

            return {
                tests: nextTests,
                evaluations: nextEvaluations,
                yourVerdicts: new Set(prev.yourVerdicts),
                adjusted: new Set(prev.adjusted),
            }
        })
    }, [filterOptions])

    // Reset to page 1 when sorting or filters change
    useEffect(() => {
        setCurrentPage(1)
    }, [sortColumn, sortDirection])
    
    // Reset to page 1 when search term changes
    useEffect(() => {
        setCurrentPage(1)
    }, [searchTerm])
    
    // Reset to page 1 when filters change (using stringified version for stable comparison)
    const filterKey = useMemo(() => {
        return [
            Array.from(filters.tests).sort((a, b) => a.localeCompare(b)).join(","),
            Array.from(filters.evaluations).sort((a, b) => a.localeCompare(b)).join(","),
            Array.from(filters.yourVerdicts)
                .map((v) => v ?? "null")
                .sort((a, b) => a.localeCompare(b))
                .join(","),
            Array.from(filters.adjusted).sort((a, b) => a.localeCompare(b)).join(","),
        ].join("|")
    }, [filters])
    
    useEffect(() => {
        setCurrentPage(1)
    }, [filterKey])

    // Keep the top scrollbar width in sync with the table, and keep both scroll positions aligned.
    useEffect(() => {
        if (!reasonColumnEnabled) return
        const scroller = tableBoxRef.current?.querySelector<HTMLDivElement>('[data-slot="table-container"]')
        const table = scroller?.querySelector("table")
        if (!scroller || !table) return

        const measure = () => {
            setTableContentWidth(table.scrollWidth)
            setTableViewportWidth(scroller.clientWidth)
        }
        const syncFromTable = () => {
            const top = topScrollRef.current
            if (top && top.scrollLeft !== scroller.scrollLeft) top.scrollLeft = scroller.scrollLeft
        }

        measure()
        const resizeObserver =
            typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
        if (resizeObserver) {
            resizeObserver.observe(scroller)
            resizeObserver.observe(table)
        } else {
            window.addEventListener("resize", measure)
        }
        scroller.addEventListener("scroll", syncFromTable, { passive: true })
        return () => {
            resizeObserver?.disconnect()
            window.removeEventListener("resize", measure)
            scroller.removeEventListener("scroll", syncFromTable)
        }
    }, [reasonColumnEnabled])

    const handleTopScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const scroller = tableBoxRef.current?.querySelector<HTMLDivElement>('[data-slot="table-container"]')
        if (scroller && scroller.scrollLeft !== e.currentTarget.scrollLeft) {
            scroller.scrollLeft = e.currentTarget.scrollLeft
        }
    }

    const showTopScrollbar = reasonColumnEnabled && tableContentWidth > tableViewportWidth

    const handleSort = (column: "evaluation") => {
        if (sortColumn === column) {
            setSortDirection(sortDirection === "asc" ? "desc" : "asc")
        } else {
            setSortColumn(column)
            setSortDirection("asc")
        }
    }

    // Apply filters and search to data
    const filteredData = useMemo(() => {
        return data.filter((row) => {
            // Filter by test
            if (!filters.tests.has(row.test)) return false

            // Filter by evaluation (display label, not raw blob)
            const evalLabel = evaluationDisplayLabelById.get(row.id)!
            if (!filters.evaluations.has(evalLabel)) return false

            // Filter by your verdict
            if (!filters.yourVerdicts.has(row.yourVerdict)) return false

            // Filter by adjusted/not adjusted
            const isAdjusted = row.yourVerdict === "disagree"
            if (isAdjusted && !filters.adjusted.has("adjusted")) return false
            if (!isAdjusted && !filters.adjusted.has("not adjusted")) return false

            // Filter by search term (case-insensitive search across all displayed columns)
            if (searchTerm.trim()) {
                const searchLower = searchTerm.toLowerCase().trim()
                const yourVerdictDisplay = 
                    row.yourVerdict === "agree" ? "agree" :
                    row.yourVerdict === "disagree" ? "disagree" : "not set"
                
                const evalLabelSearch = evaluationDisplayLabelById.get(row.id) ?? ""
                const searchableText = [
                    row.test,
                    row.prompt,
                    row.target,
                    row.response,
                    reasonColumnEnabled ? row.reasoning : "",
                    row.evaluation,
                    evalLabelSearch,
                    yourVerdictDisplay,
                    row.note,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase()
                
                if (!searchableText.includes(searchLower)) return false
            }

            return true
        })
    }, [data, filters, searchTerm, evaluationDisplayLabelById, reasonColumnEnabled])

    // Sort the filtered dataset
    const sortedData = sortColumn
        ? [...filteredData].sort((a, b) => {
              if (sortColumn === "evaluation") {
                  const comparison = (evaluationDisplayLabelById.get(a.id) ?? "").localeCompare(
                      evaluationDisplayLabelById.get(b.id) ?? ""
                  )
                  return sortDirection === "asc" ? comparison : -comparison
              }
              return 0
          })
        : filteredData

    const totalPages = Math.ceil(sortedData.length / pageSize)
    const startIndex = (currentPage - 1) * pageSize
    const endIndex = startIndex + pageSize
    const currentData = sortedData.slice(startIndex, endIndex)

    const handleRowClick = (row: TestResultTableRow) => {
        // Find the index of the row in the sorted data array
        const fullIndex = sortedData.findIndex((item) => item.id === row.id)
        if (fullIndex !== -1) {
            setSelectedRowIndex(fullIndex)
            setSheetOpen(true)
        }
    }

    const handleSheetIndexChange = (newIndex: number) => {
        setSelectedRowIndex(newIndex)
        // Update the current page if the new index is outside the current page
        const newPage = Math.floor(newIndex / pageSize) + 1
        if (newPage !== currentPage) {
            setCurrentPage(newPage)
        }
    }

    const filterCounts = useMemo(
        () =>
            getFacetedFilterCounts(
                data,
                filters,
                searchTerm,
                evaluationDisplayLabelById,
                reasonColumnEnabled
            ),
        [data, filters, searchTerm, evaluationDisplayLabelById, reasonColumnEnabled]
    )

    // Filter dropdown component
    const FilterDropdown = <T extends string | null>({
        label,
        options,
        selected,
        onToggle,
        counts,
        getDisplayLabel,
    }: {
        label: string
        options: T[]
        selected: Set<T>
        onToggle: (value: T) => void
        counts: Map<T, number>
        getDisplayLabel: (value: T) => string
    }) => {
        const [open, setOpen] = useState(false)
        const selectedCount = selected.size

        return (
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant="outline"
                        className="h-9 px-3 text-sm font-medium text-slate-700 bg-white border-slate-200 hover:bg-slate-50"
                    >
                        {label}
                            <span className="ml-1.5 text-slate-500">({selectedCount})</span>
                        <ChevronDown className="ml-2 size-4 text-slate-500" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[200px] p-2" align="start">
                    <div className="flex flex-col gap-1 max-h-[300px] overflow-y-auto">
                        {options.map((option) => {
                            const isSelected = selected.has(option)
                            const count = counts.get(option) || 0
                            const displayLabel = getDisplayLabel(option)

                            return (
                                <label
                                    key={option ?? "null"}
                                    className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
                                >
                                    <Checkbox
                                        checked={isSelected}
                                        onCheckedChange={() => onToggle(option)}
                                    />
                                    <span className="text-sm text-slate-700 flex-1">{displayLabel}</span>
                                    <span className="text-xs text-slate-500">{count}</span>
                                </label>
                            )
                        })}
                    </div>
                </PopoverContent>
            </Popover>
        )
    }

    return (
        <div className="flex flex-col w-full gap-4">
            {/* Filters and Search */}
            <div className="flex flex-wrap items-center gap-2">
                <FilterDropdown<string>
                    label="Test"
                    options={filterOptions.tests}
                    selected={filters.tests}
                    onToggle={(value) => {
                        setFilters((prev) => {
                            const newSet = new Set(prev.tests)
                            if (newSet.has(value)) {
                                newSet.delete(value)
                            } else {
                                newSet.add(value)
                            }
                            return { ...prev, tests: newSet }
                        })
                    }}
                    counts={filterCounts.testCounts}
                    getDisplayLabel={(value) => value || ""}
                />
                <FilterDropdown<string>
                    label="Evaluation"
                    options={filterOptions.evaluations}
                    selected={filters.evaluations}
                    onToggle={(value) => {
                        setFilters((prev) => {
                            const newSet = new Set(prev.evaluations)
                            if (newSet.has(value)) {
                                newSet.delete(value)
                            } else {
                                newSet.add(value)
                            }
                            return { ...prev, evaluations: newSet }
                        })
                    }}
                    counts={filterCounts.evaluationCounts}
                    getDisplayLabel={(value) => value || ""}
                />
                <FilterDropdown<string | null>
                    label="Your Agreement with Evaluation"
                    options={filterOptions.yourVerdicts}
                    selected={filters.yourVerdicts}
                    onToggle={(value) => {
                        setFilters((prev) => {
                            const newSet = new Set(prev.yourVerdicts)
                            if (newSet.has(value)) {
                                newSet.delete(value)
                            } else {
                                newSet.add(value)
                            }
                            return { ...prev, yourVerdicts: newSet }
                        })
                    }}
                    counts={filterCounts.yourVerdictCounts}
                    getDisplayLabel={(value) => {
                        if (value === "agree") return "Agree"
                        if (value === "disagree") return "Disagree"
                        return "Not Set"
                    }}
                />
                <FilterDropdown<string>
                    label="Adjusted/Not Adjusted"
                    options={filterOptions.adjustedOptions}
                    selected={filters.adjusted}
                    onToggle={(value) => {
                        setFilters((prev) => {
                            const newSet = new Set(prev.adjusted)
                            if (newSet.has(value)) {
                                newSet.delete(value)
                            } else {
                                newSet.add(value)
                            }
                            return { ...prev, adjusted: newSet }
                        })
                    }}
                    counts={filterCounts.adjustedCounts}
                    getDisplayLabel={(value) => {
                        if (value === "adjusted") return "Adjusted"
                        return "Not Adjusted"
                    }}
                />
                {/* Search Bar */}
                <div className="relative ml-auto">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 size-4 text-slate-400" />
                    <Input
                        type="text"
                        placeholder="Search across all columns..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="pl-9 h-9 w-full max-w-md"
                    />
                </div>
            </div>

            <div
                ref={tableBoxRef}
                className={`border border-slate-200 rounded-[12px] overflow-hidden ${
                    reasonColumnEnabled ? "table-scroll-top-bar" : ""
                }`}
            >
                {showTopScrollbar && (
                    <div
                        ref={topScrollRef}
                        onScroll={handleTopScroll}
                        className="overflow-x-auto overflow-y-hidden bg-slate-100 border-b border-slate-200"
                    >
                        <div style={{ width: tableContentWidth, height: 1 }} />
                    </div>
                )}
                <Table className={reasonColumnEnabled ? "w-max min-w-full" : undefined}>
                    <TableHeader>
                        <TableRow className="bg-slate-100 hover:bg-slate-100 border-0">
                            <TableHead className={`${colW.test} px-0 py-2 ${colW.gap}`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500 pl-4">Test</p>
                            </TableHead>
                            <TableHead className={`${colW.prompt} px-0 py-2 ${colW.gap}`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500">Prompt</p>
                            </TableHead>
                            <TableHead className={`${colW.text} px-0 py-2 ${colW.gap}`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500">Target</p>
                            </TableHead>
                            <TableHead className={`${colW.response} px-0 py-2 ${colW.gap}`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500">Response</p>
                            </TableHead>
                            <TableHead className={`${colW.evaluation} px-0 py-2 ${colW.gap}`}>
                                <div className="flex gap-1 items-center">
                                    <button
                                        onClick={() => handleSort("evaluation")}
                                        className="flex gap-1 items-center hover:opacity-70 transition-opacity"
                                    >
                                        <p className="font-medium text-[14px] leading-[14px] text-slate-500 whitespace-pre">
                                            Evaluation
                                        </p>
                                        <ArrowUpDown className="size-4 text-slate-500" />
                                    </button>
                                </div>
                            </TableHead>
                            {reasonColumnEnabled && (
                                <TableHead
                                    data-testid="test-result-table-reason-header"
                                    className={`${colW.text} px-0 py-2 ${colW.gap}`}
                                >
                                    <p className="font-medium text-[14px] leading-[14px] text-slate-500">Reason</p>
                                </TableHead>
                            )}
                            <TableHead className={`${colW.agreement} px-0 py-2 ${colW.gap}`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500">Agree w/<br />Eval?</p>
                            </TableHead>
                            <TableHead className={`${colW.note} px-0 py-2`}>
                                <p className="font-medium text-[14px] leading-[14px] text-slate-500">Note</p>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {currentData.map((row) => (
                            <TableRow
                                key={row.id}
                                className="border-b border-slate-200 hover:bg-slate-50 h-[120px] cursor-pointer"
                                onClick={() => handleRowClick(row)}
                            >
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className={`${colW.test} h-full max-h-[116px] overflow-y-auto pl-4`}>
                                        <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                            {row.test}
                                        </p>
                                    </div>
                                </TableCell>
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className={`${colW.prompt} h-full max-h-[116px] overflow-y-auto`}>
                                        <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                            {row.prompt}
                                        </p>
                                    </div>
                                </TableCell>
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className={`${colW.text} h-full max-h-[116px] overflow-y-auto`}>
                                        <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                            {row.target}
                                        </p>
                                    </div>
                                </TableCell>
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className={`${colW.response} h-full max-h-[116px] overflow-y-auto`}>
                                        <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                            {row.response}
                                        </p>
                                    </div>
                                </TableCell>
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className="flex gap-1.5 items-start">
                                        <div
                                            className={`inline-flex items-center justify-center px-1 py-1 rounded-[6px] border ${
                                                !row.isPromptRunning && row.score === 1
                                                    ? "bg-green-100 border-green-200"
                                                    : "bg-red-100 border-red-200"
                                            }`}
                                        >
                                            <p
                                                className={`font-semibold text-[12px] leading-normal whitespace-pre text-nowrap ${
                                                    !row.isPromptRunning && row.score === 1
                                                        ? "text-green-800"
                                                        : "text-red-800"
                                                }`}
                                            >
                                                {evaluationDisplayLabelById.get(row.id)!}
                                            </p>
                                        </div>
                                    </div>
                                </TableCell>
                                {reasonColumnEnabled && (
                                    <TableCell
                                        data-testid="test-result-table-reason-cell"
                                        className={`px-0 py-2 align-top ${colW.gap}`}
                                    >
                                        <div className={`${colW.text} h-full max-h-[116px] overflow-y-auto`}>
                                            <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                                {row.reasoning}
                                            </p>
                                        </div>
                                    </TableCell>
                                )}
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className="flex flex-col items-start">
                                        <ToggleGroup
                                            type="single"
                                            onClick={(e) => e.stopPropagation()}
                                            value={row.yourVerdict ?? ""}
                                            onValueChange={(value) => {
                                                if (onDataChange) {
                                                    onDataChange(row.id, {
                                                        yourVerdict: value === "" ? null : (value as "agree" | "disagree" | null),
                                                    })
                                                }
                                            }}
                                            spacing={0}
                                            className="bg-slate-200 border border-slate-200 rounded-[6px] p-0 shadow-none"
                                        >
                                            <ToggleGroupItem
                                                value="agree"
                                                className={`p-1.5 rounded-none rounded-l-[6px] border-0 ${row.yourVerdict === "agree" ? "bg-white" : "bg-transparent hover:bg-white/50"}`}
                                            >
                                                <ThumbsUp
                                                    className={`size-[15px] ${row.yourVerdict === "agree" ? "text-green-700" : "text-slate-500"}`}
                                                />
                                            </ToggleGroupItem>
                                            <ToggleGroupItem
                                                value="disagree"
                                                className={`p-1.5 rounded-none rounded-r-[6px] border-0 ${row.yourVerdict === "disagree" ? "bg-white" : "bg-transparent hover:bg-white/50"}`}
                                            >
                                                <ThumbsDown
                                                    className={`size-[15px] ${row.yourVerdict === "disagree" ? "text-red-700" : "text-slate-500"}`}
                                                />
                                            </ToggleGroupItem>
                                        </ToggleGroup>
                                    </div>
                                </TableCell>
                                <TableCell className={`px-0 py-2 align-top ${colW.gap}`}>
                                    <div className={`${colW.note} h-full max-h-[116px] overflow-y-auto`}>
                                        {row.note && (
                                            <p className="font-medium text-[14px] text-black leading-[20px] whitespace-pre-wrap break-words">
                                                {row.note}
                                            </p>
                                        )}
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between mt-4">
                    <div className="text-sm text-slate-500">
                        Showing {startIndex + 1} to {Math.min(endIndex, sortedData.length)} of {sortedData.length} results
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                            disabled={currentPage === 1}
                            className="h-8 px-3"
                        >
                            <ChevronLeft className="size-4" />
                            <span>Previous</span>
                        </Button>
                        <div className="flex items-center gap-1">
                            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
                                if (
                                    page === 1 ||
                                    page === totalPages ||
                                    (page >= currentPage - 1 && page <= currentPage + 1)
                                ) {
                                    return (
                                        <Button
                                            key={page}
                                            variant={currentPage === page ? "default" : "outline"}
                                            size="sm"
                                            onClick={() => setCurrentPage(page)}
                                            className="h-8 w-8 p-0"
                                        >
                                            {page}
                                        </Button>
                                    )
                                } else if (page === currentPage - 2 || page === currentPage + 2) {
                                    return (
                                        <span key={page} className="px-2 text-slate-500">
                                            ...
                                        </span>
                                    )
                                }
                                return null
                            })}
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                            disabled={currentPage === totalPages}
                            className="h-8 px-3"
                        >
                            <span>Next</span>
                            <ChevronRight className="size-4" />
                        </Button>
                    </div>
                </div>
            )}

            {/* Test Result Sheet */}
            <TestResultSheet
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                data={sortedData}
                currentIndex={selectedRowIndex}
                onIndexChange={handleSheetIndexChange}
                onDataChange={onDataChange}
                onPromptRegenerated={onPromptRegenerated}
                isBulkRegenerating={isBulkRegenerating}
            />
        </div>
    )
}

