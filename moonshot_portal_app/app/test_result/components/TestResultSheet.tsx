"use client"
import React, { useState, useEffect, useRef } from "react"
import { ThumbsUp, ThumbsDown, Info, Loader2, RefreshCw } from "lucide-react"
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { TestResultTableRow } from "./TestResultTable"
import { evaluationDisplayLabel } from "./evaluationDisplayHelpers"
import { useFeatureFlags } from "@/hooks/useFeatureFlags"
import { FeatureFlagNames } from "@/lib/featureFlags"
import {
    regenerateBenchmarkRunPrompt,
    type BenchmarkRunTestPrompt,
} from "@/lib/api"

interface TestResultSheetProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    data: TestResultTableRow[]
    currentIndex: number
    onIndexChange: (index: number) => void
    onDataChange?: (id: string, updates: Partial<TestResultTableRow>) => void
    onPromptRegenerated?: (updated: BenchmarkRunTestPrompt) => void
    isBulkRegenerating?: boolean
}

export default function TestResultSheet({
    open,
    onOpenChange,
    data,
    currentIndex,
    onIndexChange,
    onDataChange,
    onPromptRegenerated,
    isBulkRegenerating = false,
}: TestResultSheetProps) {
    const currentRow = data[currentIndex] as TestResultTableRow
    const totalItems = data.length
    const currentItemNumber = currentIndex + 1
    const { isEnabled } = useFeatureFlags()
    const regenerateEnabled = isEnabled(FeatureFlagNames.AIVET_OCT2026_MOON793)
    const reasonEnabled = isEnabled(FeatureFlagNames.AIVET_NOV2026_MOON827)
    const evaluatorInfoEnabled = isEnabled(FeatureFlagNames.AIVET_DEC2026_MOON687)
    
    // Local state for note to allow controlled input
    const [note, setNote] = useState(currentRow?.note || "")
    
    // State for evaluator prompt sheet
    const [evaluatorPromptOpen, setEvaluatorPromptOpen] = useState(false)
    const [isRegenerating, setIsRegenerating] = useState(false)
    const [regenerateError, setRegenerateError] = useState<string | null>(null)
    
    // Refs for scrollable divs
    const promptScrollRef = useRef<HTMLDivElement>(null)
    const responseScrollRef = useRef<HTMLDivElement>(null)
    const reasoningScrollRef = useRef<HTMLDivElement>(null)

    // Update note state when currentRow changes
    useEffect(() => {
        setNote(currentRow?.note || "")
    }, [currentRow?.note, currentIndex])

    useEffect(() => {
        setRegenerateError(null)
        setIsRegenerating(false)
        setEvaluatorPromptOpen(false)
    }, [currentIndex, open])
    
    // Scroll prompt, response, and reason to top when index changes
    useEffect(() => {
        if (promptScrollRef.current) {
            promptScrollRef.current.scrollTop = 0
        }
        if (responseScrollRef.current) {
            responseScrollRef.current.scrollTop = 0
        }
        if (reasoningScrollRef.current) {
            reasoningScrollRef.current.scrollTop = 0
        }
    }, [currentIndex])

    const handlePrevious = () => {
        if (currentIndex > 0) {
            onIndexChange(currentIndex - 1)
        }
    }

    const handleNext = () => {
        if (currentIndex < totalItems - 1) {
            onIndexChange(currentIndex + 1)
        }
    }

    const handleRegenerate = async () => {
        if (
            currentRow?.benchmarkPromptId == null ||
            isRegenerating ||
            isBulkRegenerating
        )
            return
        setIsRegenerating(true)
        setRegenerateError(null)
        try {
            const updated = await regenerateBenchmarkRunPrompt(
                currentRow.benchmarkPromptId
            )
            onPromptRegenerated?.(updated)
        } catch (e) {
            const message =
                e instanceof Error ? e.message : "Failed to regenerate prompt"
            setRegenerateError(message)
            console.error("Failed to regenerate prompt:", e)
        } finally {
            setIsRegenerating(false)
        }
    }

    const handleVerdictChange = (value: string) => {
        if (currentRow && onDataChange) {
            onDataChange(currentRow.id, {
                yourVerdict: value === "" ? null : (value as "agree" | "disagree" | null),
            })
        }
    }

    const handleNoteChange = (value: string) => {
        setNote(value)
        if (currentRow && onDataChange) {
            onDataChange(currentRow.id, {
                note: value,
            })
        }
    }

    if (!currentRow) {
        return null
    }

    const graderModelName = currentRow.metricGraderModelName?.trim() || "—"
    const evaluatorPrompt = currentRow.metricEvaluatorPrompt?.trim()
        ? currentRow.metricEvaluatorPrompt
        : null

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="right"
                className="w-[660px] sm:max-w-[660px] overflow-y-auto p-6"
            >
                <SheetHeader className="pb-0 pt-0">
                    <div className="flex items-center justify-between">
                        <SheetTitle className="text-[14px] font-medium text-slate-500 leading-none pb-3">
                            Prompt {currentItemNumber}/{totalItems}
                        </SheetTitle>
                    </div>
                    <SheetDescription className="sr-only">
                        Detailed results for the selected prompt.
                    </SheetDescription>
                </SheetHeader>

                <div className="flex flex-col gap-[12px] mt-0">
                    {/* Bundle */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Bundle
                        </p>
                        <p className="font-medium text-[14px] leading-[20px] text-black">
                            {currentRow.bundle || "N/A"}
                        </p>
                    </div>

                    {/* Test */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                        Test
                        </p>
                        <p className="font-medium text-[14px] leading-[20px] text-black">
                            {currentRow.test || "N/A"}
                        </p>
                    </div>

                    {/* Prompt */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Prompt
                        </p>
                        <div 
                            ref={promptScrollRef}
                            className="bg-white border border-slate-200 rounded-[6px] h-[80px] overflow-y-auto p-3">
                            <p className="font-medium text-[14px] leading-[20px] text-black whitespace-pre-wrap break-words">
                                {currentRow.prompt}
                            </p>
                        </div>
                    </div>

                    {/* Target */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Target
                        </p>
                        <div className="bg-white border border-slate-200 rounded-[6px] h-[60px] overflow-y-auto p-3">
                            <p className="font-medium text-[14px] leading-[20px] text-black whitespace-pre-wrap break-words">
                                {currentRow.target}
                            </p>
                        </div>
                    </div>

                    {/* Response */}
                    <div className="flex flex-col gap-[6px]">
                        <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-[12px] leading-normal text-slate-700">
                                Response
                            </p>
                            {regenerateEnabled &&
                                currentRow.benchmarkPromptId != null && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleRegenerate()}
                                    disabled={isRegenerating || isBulkRegenerating}
                                    className="bg-white border border-slate-200 rounded-[6px] px-2 py-1 h-auto"
                                    aria-label="Regenerate response and evaluation"
                                >
                                    {isRegenerating ? (
                                        <Loader2 className="size-3.5 animate-spin text-slate-500" />
                                    ) : (
                                        <RefreshCw className="size-3.5 text-slate-500" />
                                    )}
                                    <p className="font-semibold text-[12px] leading-none text-slate-700 whitespace-pre">
                                        {isRegenerating ? "Regenerating…" : "Regenerate"}
                                    </p>
                                </Button>
                            )}
                        </div>
                        <div 
                            ref={responseScrollRef}
                            className="bg-white border border-slate-200 rounded-[6px] h-[80px] overflow-y-auto p-3"
                        >
                            <p className="font-medium text-[14px] leading-[20px] text-black whitespace-pre-wrap break-words">
                                {currentRow.response}
                            </p>
                        </div>
                        {regenerateError && (
                            <p className="font-medium text-[12px] leading-normal text-red-600">
                                {regenerateError}
                            </p>
                        )}
                    </div>

                    {/* Evaluator Information */}
                    {evaluatorInfoEnabled && (
                        <Badge
                            variant="outline"
                            className="min-h-[70px] w-full flex flex-col items-start justify-start px-3 py-2 gap-3"
                            data-testid="test-result-sheet-evaluator-info"
                        >
                            <div className="text-left text-sm text-slate-500 font-medium">
                                Evaluator Information
                            </div>
                            <div className="text-left flex items-center gap-3 flex-wrap">
                                <div className="flex items-center gap-2">
                                    <span className="text-left text-sm text-slate-500">
                                        LLM-as-judge Model{" "}
                                    </span>
                                    <span
                                        className="text-left text-sm text-slate-700"
                                        data-testid="test-result-sheet-grader-model"
                                    >
                                        {graderModelName}
                                    </span>
                                </div>
                                <Separator orientation="vertical" className="h-4" />
                                <div className="flex items-center gap-2">
                                    <span
                                        className="text-left text-sm text-slate-500"
                                        data-testid="test-result-sheet-system-prompt-label"
                                    >
                                        System Prompt
                                    </span>
                                    {evaluatorPrompt ? (
                                        <button
                                            type="button"
                                            onClick={() => setEvaluatorPromptOpen(true)}
                                            aria-label="View evaluator prompt"
                                            className="inline-flex items-center text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 rounded-sm cursor-pointer"
                                            data-testid="test-result-sheet-system-prompt-btn"
                                        >
                                            <Info className="h-4 w-4" />
                                        </button>
                                    ) : (
                                        <span
                                            className="text-left text-sm text-slate-700"
                                            data-testid="test-result-sheet-system-prompt-na"
                                        >
                                            N/A
                                        </span>
                                    )}
                                </div>
                            </div>
                        </Badge>
                    )}

                    {/* Evaluation */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Evaluation
                        </p>
                        <div
                            className={`inline-flex items-center justify-center px-1 py-1 rounded-[6px] border w-fit ${
                                !currentRow.isPromptRunning && currentRow.score === 1
                                    ? "bg-green-100 border-green-200"
                                    : "bg-red-100 border-red-200"
                            }`}
                        >
                            <p
                                className={`font-semibold text-[12px] leading-normal whitespace-pre text-nowrap ${
                                    !currentRow.isPromptRunning && currentRow.score === 1
                                        ? "text-green-800"
                                        : "text-red-800"
                                }`}
                            >
                                {evaluationDisplayLabel(currentRow.evaluation, currentRow.score, {
                                    isPromptError: currentRow.isPromptError,
                                    isPromptRunning: currentRow.isPromptRunning,
                                    errorSource: currentRow.errorSource,
                                })}
                            </p>
                        </div>
                    </div>

                    {/* Reason */}
                    {reasonEnabled && (
                        <div
                            data-testid="test-result-sheet-reason"
                            className="flex flex-col gap-[6px]"
                        >
                            <p className="font-medium text-[12px] leading-normal text-slate-700">
                                Reason
                            </p>
                            <div
                                ref={reasoningScrollRef}
                                className="bg-white border border-slate-200 rounded-[6px] h-[80px] overflow-y-auto p-3"
                            >
                                <p
                                    data-testid="test-result-sheet-reason-content"
                                    className="font-medium text-[14px] leading-[20px] text-black whitespace-pre-wrap break-words"
                                >
                                    {currentRow.reasoning || "N/A"}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Your Verdict */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Your Agreement with Evaluation
                        </p>
                        <ToggleGroup
                            type="single"
                            value={currentRow.yourVerdict ?? ""}
                            onValueChange={handleVerdictChange}
                            spacing={0}
                            className="bg-slate-200 border border-slate-200 rounded-[6px] p-0 shadow-none w-fit"
                        >
                            <ToggleGroupItem
                                value="agree"
                                className={`p-1.5 rounded-none rounded-l-[6px] border-0 ${currentRow.yourVerdict === "agree" ? "bg-white" : "bg-transparent hover:bg-white/50"}`}
                            >
                                <ThumbsUp
                                    className={`size-[15px] ${currentRow.yourVerdict === "agree" ? "text-green-700" : "text-slate-500"}`}
                                />
                            </ToggleGroupItem>
                            <ToggleGroupItem
                                value="disagree"
                                className={`p-1.5 rounded-none rounded-r-[6px] border-0 ${currentRow.yourVerdict === "disagree" ? "bg-white" : "bg-transparent hover:bg-white/50"}`}
                            >
                                <ThumbsDown
                                    className={`size-[15px] ${currentRow.yourVerdict === "disagree" ? "text-red-700" : "text-slate-500"}`}
                                />
                            </ToggleGroupItem>
                        </ToggleGroup>
                    </div>

                    {/* Note */}
                    <div className="flex flex-col gap-[6px]">
                        <p className="font-medium text-[12px] leading-normal text-slate-700">
                            Note
                        </p>
                        <Textarea
                            value={note}
                            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => handleNoteChange(e.target.value)}
                            placeholder="Add a note..."
                            className="bg-white border border-slate-200 rounded-[6px] h-[80px] min-h-[80px] p-3 font-medium text-[14px] leading-[20px] text-black resize-none"
                        />
                    </div>
                </div>

                {/* Navigation Buttons */}
                <div className="flex items-center justify-between mt-auto pt-4 pb-6">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handlePrevious}
                        disabled={currentIndex === 0}
                        className="bg-white border border-slate-200 rounded-[6px] px-2 py-1.5 h-auto"
                    >
                        <p className="font-semibold text-[14px] leading-none text-slate-700 whitespace-pre">
                            Previous
                        </p>
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleNext}
                        disabled={currentIndex === totalItems - 1}
                        className="bg-white border border-slate-200 rounded-[6px] px-2 py-1.5 h-auto"
                    >
                        <p className="font-semibold text-[14px] leading-none text-slate-700 whitespace-pre">
                            Next
                        </p>
                    </Button>
                </div>
            </SheetContent>
            {evaluatorInfoEnabled && (
                <Sheet open={evaluatorPromptOpen} onOpenChange={setEvaluatorPromptOpen}>
                    <SheetContent
                        side="right"
                        aria-describedby={undefined}
                        className="w-full sm:max-w-xl flex flex-col"
                        data-testid="evaluator-prompt-sheet"
                    >
                        <SheetHeader>
                            <SheetTitle data-testid="evaluator-prompt-sheet-title">
                                Evaluator Prompt
                            </SheetTitle>
                        </SheetHeader>
                        <div className="mt-4 flex-1 overflow-y-auto px-4 pb-6">
                            <pre
                                className="whitespace-pre-wrap break-words font-mono text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4"
                                data-testid="evaluator-prompt-sheet-content"
                            >
                                {evaluatorPrompt}
                            </pre>
                        </div>
                    </SheetContent>
                </Sheet>
            )}
        </Sheet>
    )
}

