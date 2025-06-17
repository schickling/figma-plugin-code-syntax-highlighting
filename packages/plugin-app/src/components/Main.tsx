import type { RunMessage } from '@internal/plugin-shared'
import { isRunDoneMessage, isSelectionChangeMessage } from '@internal/plugin-shared'
import { Analytics } from '@vercel/analytics/react'
import React, { useEffect, useMemo, useState } from 'react'
import { Icon } from 'react-figma-plugin-ds'
import type { BuiltinLanguage, BuiltinTheme } from 'shikiji'
import * as shiki from 'shikiji'

import { makeExposedPromise } from '../utils'
import { env } from '../utils/env'
import { loadBrowserFonts, useFonts } from '../utils/fonts'
import { usePersistedState, useThemeHighlighter } from '../utils/hooks'
import { Editor } from './Editor'
import { Sidebar } from './Sidebar'

const defaultCode = `\
// Select some text in Figma ...
// or paste your code snippet here
`

const Main: React.FC = () => {
  const availableFigmaFonts = useMemo(() => makeExposedPromise<string[]>(), [])
  const fontRes = useFonts({
    resolveAvailableFonts: () => (env === 'Figma' ? availableFigmaFonts.promise : loadBrowserFonts()),
  })

  const [themeName, setThemeName] = usePersistedState<BuiltinTheme>({
    initialValue: 'github-dark',
    storageKey: 'theme',
  })
  const [code, setCode] = usePersistedState({ initialValue: defaultCode, storageKey: 'code' })
  const [language, setLanguage] = usePersistedState<BuiltinLanguage>({ initialValue: 'typescript', storageKey: 'lang' })
  const [includeLineNumbers, setIncludeLineNumbers] = usePersistedState({
    initialValue: false,
    storageKey: 'line-numbers',
  })
  const [overwriteExisting, setOverwriteExisting] = usePersistedState({
    initialValue: false,
    storageKey: 'overwrite-text',
  })
  const [overwriteExistingEnabled, setOverwriteExistingEnabled] = useState(false)
  const [includeBackground, setIncludeBackground] = usePersistedState({
    initialValue: true,
    storageKey: 'include-background',
  })
  const [fontSize, setFontSize] = usePersistedState({ initialValue: 13, storageKey: 'font-size' })

  const { result: highlighter, isLoading: isHighlighterLoading, error: themeError } = useThemeHighlighter(themeName, language)
  const shikiTokens = useMemo(
    () =>
      highlighter?.highlighter?.codeToThemedTokens(code, { theme: highlighter.themeName, lang: highlighter.language }),
    [highlighter, code],
  )
  const [isFigmaLoading, setIsFigmaLoading] = useState(false)

  const themeData = useMemo(() => {
    const theme = highlighter?.highlighter.getTheme(highlighter.themeName)
    return theme ? { bg: theme.bg, fg: theme.fg } : undefined
  }, [highlighter])

  useEffect(() => {
    onmessage = (event) => {
      console.log({ event })
      if (!event.data.pluginMessage) {
        return
      }

      const msg = event.data.pluginMessage

      if (isSelectionChangeMessage(msg)) {
        if (msg.isText) {
          setCode(msg.selection!.text)
          setFontSize(msg.selection!.fontSize)
        }
        setOverwriteExistingEnabled(msg.isText)
      } else if (isRunDoneMessage(msg)) {
        setIsFigmaLoading(false)
      } else if (event.data.pluginMessage.type === 'AVAILABLE_FONTS') {
        availableFigmaFonts.resolve(event.data.pluginMessage.monoFontFamilies)
      }
    }

    parent.postMessage({ pluginMessage: { type: 'INIT' } }, '*')
  }, [setCode, setFontSize, availableFigmaFonts])

  const execRun = async () => {
    setIsFigmaLoading(true)

    const runMessage: RunMessage = {
      type: 'RUN',
      shikiTokens: shikiTokens!,
      themeData: themeData!,
      fontFamily: fontRes.fontResult!.activeFont,
      fontSize,
      overwriteExisting: overwriteExisting && overwriteExistingEnabled,
      includeBackground,
      includeLineNumbers: includeBackground && includeLineNumbers,
    }
    parent.postMessage({ pluginMessage: runMessage }, '*')
  }

  const runPrettier = async () => {
    // NOTE we're lazy-loading prettier in order to speed up the initial load time
    const { formatText } = await import('../utils/prettier')
    const formattedCode = await formatText(code, language)
    setCode(formattedCode)
  }

  React.useEffect(() => {
    if (env !== 'Figma') return

    document.addEventListener('keydown', (e) => {
      if (e.code === 'KeyR' && (e.ctrlKey || e.metaKey)) {
        document.location.reload()
      }
    })
  }, [])

  if (fontRes.isLoading || isHighlighterLoading) {
    return (
      <div className="flex items-center justify-center w-full h-full">
        <div className="flex flex-col items-center space-y-2 text-sm text-gray-700">
          <div className="flex items-center space-x-1">
            <div className="transform scale-75">
              <Icon className="animate-spin fix-icon" name="spinner" />
            </div>
            <div>Loading {isHighlighterLoading ? `theme: ${themeName}` : 'fonts'}...</div>
          </div>
          {themeError && (
            <div className="text-xs text-orange-600 text-center max-w-xs">
              {themeError}
            </div>
          )}
        </div>
      </div>
    )
  }

  // If there's a theme error but we're not loading, show an error state
  if (themeError && !highlighter) {
    return (
      <div className="flex items-center justify-center w-full h-full">
        <div className="flex flex-col items-center space-y-2 text-sm text-red-600 text-center">
          <div>❌ Theme Loading Failed</div>
          <div className="text-xs max-w-xs">{themeError}</div>
          <button 
            onClick={() => window.location.reload()} 
            className="px-3 py-1 text-xs bg-red-100 border border-red-300 rounded hover:bg-red-200"
          >
            Reload Plugin
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full h-full">
      <Analytics />

      <Editor
        {...{
          themeName,
          fontFamily: fontRes.fontResult.activeFont,
          fontSize,
          themeData: themeData!,
          theme: highlighter!.themeName,
          highlighter: highlighter!.highlighter,
          includeLineNumbers: includeLineNumbers,
          language: highlighter!.language,
          code: code,
          setCode: setCode,
          lineHeight: fontSize * 1.5,
        }}
      />
      <Sidebar
        {...{
          lineNumbers: includeLineNumbers,
          setLineNumbers: setIncludeLineNumbers,
          includeBackground,
          setIncludeBackground,
          overwriteExisting,
          setOverwriteExisting,
          overwriteExistingEnabled,
          themeName: highlighter!.themeName,
          setThemeName,
          language: highlighter!.language,
          setLanguage,
          fontSize,
          setFontSize,
          fontFamily: fontRes.fontResult.activeFont,
          setFontFamily: fontRes.fontResult.setActiveFont,
          monoFontFamilies: fontRes.fontResult.availableFonts,
          runPrettier,
          execRun,
          isFigmaLoading,
        }}
      />
    </div>
  )
}

export default Main
