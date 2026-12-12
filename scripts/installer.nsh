!macro customInit
  IfFileExists "$APPDATA\pos-pro\pos.sqlite" done
  IfFileExists "$APPDATA\pos-pro\IndexedDB\file__0.indexeddb.leveldb\CURRENT" legacy
  IfFileExists "$APPDATA\POS Pro\pos.sqlite" done
  IfFileExists "$APPDATA\POS Pro\IndexedDB\file__0.indexeddb.leveldb\CURRENT" legacy done
  legacy:
    MessageBox MB_OK|MB_ICONEXCLAMATION "Se encontraron datos de POS Pro 1.0. Conserva tu instalación anterior. POS Pro 1.1 usa SQLite y requiere una migración de esos datos." /SD IDOK
    SetErrorLevel 1
    Quit
  done:
!macroend
