import type { DependencyList } from 'react'
import React from 'react'
import { useEffect, useMemo, useState } from 'react'
import type { BuiltinLanguage, BuiltinTheme } from 'shikiji'
import * as shiki from 'shikiji'

export const useAsyncMemo = <T>(fn: () => Promise<T>, deps: DependencyList): T | undefined => {
  const [val, setVal] = useState<T | undefined>(undefined)

  useEffect(() => {
    if (val !== undefined) {
      setVal(undefined)
    }

    // Create a timeout promise that rejects after 10 seconds
    const timeoutPromise = new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error('Theme loading timeout')), 10000)
    })

    // Race between the actual function and timeout
    Promise.race([fn(), timeoutPromise])
      .then((_) => setVal(_))
      .catch((error) => {
        console.error('useAsyncMemo error:', error)
        // Keep val as undefined so the loading state continues
        // This will be handled by the fallback logic in Main.tsx
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return val
}

export const usePersistedState = <T>({
  initialValue,
  storageKey,
  storageDebounceMs = 50,
}: {
  initialValue: T
  storageKey: string
  storageDebounceMs?: number
}): [T, (_: T) => unknown] => {
  const persistedVal = useMemo(() => {
    const jsonVal = localStorage.getItem(storageKey)
    return jsonVal ? JSON.parse(jsonVal) : undefined
  }, [storageKey])
  const [val, setVal] = useState<T>(persistedVal ?? initialValue)

  const timeoutRef = React.useRef<number | undefined>(undefined)
  const updateValue = React.useCallback(
    (_: T) => {
      setVal(_)
      clearTimeout(timeoutRef.current)
      timeoutRef.current = window.setTimeout(() => {
        const jsonVal = JSON.stringify(_)
        localStorage.setItem(storageKey, jsonVal)
      }, storageDebounceMs)
    },
    [storageDebounceMs, storageKey],
  )

  useEffect(() => {
    const jsonVal = localStorage.getItem(storageKey)
    if (jsonVal) {
      setVal(JSON.parse(jsonVal))
    }

    return () => clearTimeout(timeoutRef.current)
  }, [initialValue, storageKey, storageDebounceMs])

  return [val, updateValue]
}

export const useThemeHighlighter = (themeName: BuiltinTheme, language: BuiltinLanguage) => {
  const [result, setResult] = useState<{ highlighter: shiki.Highlighter; themeName: BuiltinTheme; language: BuiltinLanguage } | undefined>(undefined)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setIsLoading(true)
    setError(null)
    setResult(undefined)

    // Add abort controller to cancel requests when dependencies change
    const abortController = new AbortController()

    const loadTheme = async (theme: BuiltinTheme): Promise<{ highlighter: shiki.Highlighter; themeName: BuiltinTheme; language: BuiltinLanguage }> => {
      console.log(`Attempting to load theme: ${theme}`)
      
      // Create a timeout promise that rejects after 8 seconds
      const timeoutPromise = new Promise<never>((_, reject) => {
        const timeoutId = window.setTimeout(() => reject(new Error(`Theme loading timeout for ${theme}`)), 8000)
        
        // Clean up timeout if aborted
        abortController.signal.addEventListener('abort', () => {
          clearTimeout(timeoutId)
          reject(new Error('Theme loading aborted'))
        })
      })

      // Race between theme loading and timeout
      const highlighter = await Promise.race([
        shiki.getHighlighter({ themes: [theme], langs: [language] }),
        timeoutPromise
      ])

      // Check if request was aborted
      if (abortController.signal.aborted) {
        throw new Error('Theme loading aborted')
      }

      return { highlighter, themeName: theme, language }
    }

    const loadWithFallback = async () => {
      try {
        // Try loading the requested theme first
        const result = await loadTheme(themeName)
        
        // Check if component was unmounted or dependencies changed
        if (abortController.signal.aborted) return
        
        console.log(`Successfully loaded theme: ${themeName}`)
        setResult(result)
        setIsLoading(false)
      } catch (error) {
        // Check if component was unmounted or dependencies changed
        if (abortController.signal.aborted) return
        
        console.error(`Failed to load theme ${themeName}:`, error)
        
        // If the requested theme is not github-dark, try fallback
        if (themeName !== 'github-dark') {
          try {
            console.log('Falling back to github-dark theme')
            const fallbackResult = await loadTheme('github-dark')
            
            // Check if component was unmounted or dependencies changed
            if (abortController.signal.aborted) return
            
            console.log('Successfully loaded fallback theme: github-dark')
            setResult(fallbackResult)
            setError(`Failed to load ${themeName}, using github-dark as fallback`)
            setIsLoading(false)
          } catch (fallbackError) {
            // Check if component was unmounted or dependencies changed
            if (abortController.signal.aborted) return
            
            console.error('Failed to load fallback theme github-dark:', fallbackError)
            setError(`Failed to load both ${themeName} and github-dark themes`)
            setIsLoading(false)
          }
        } else {
          // If github-dark itself failed, that's a serious problem
          console.error('Failed to load github-dark theme:', error)
          setError('Failed to load github-dark theme')
          setIsLoading(false)
        }
      }
    }

    loadWithFallback()

    // Cleanup function to abort any pending requests
    return () => {
      abortController.abort()
    }
  }, [themeName, language])

  return { result, isLoading, error }
}
