TARGET       :=  $(notdir $(CURDIR))
BUILD        :=  build
LIBBUTANO    :=  $(or $(LIBBUTANO), butano/butano)
PYTHON       :=  $(or $(PYTHON), python)
SOURCES      :=  $(or $(SOURCES), src)
INCLUDES     :=  $(or $(INCLUDES), include)
DATA         :=
GRAPHICS     :=  graphics
AUDIO        :=  audio
AUDIOBACKEND :=  maxmod
AUDIOTOOL    :=
DMGAUDIO     :=  dmg_audio
DMGAUDIOBACKEND :=  default
ROMTITLE     :=  $(or $(ROMTITLE), GBA Studio 2D Sample Game)
ROMCODE      :=  $(or $(ROMCODE), MOFS)
USERFLAGS    :=  $(or $(USERFLAGS), )
USERCXXFLAGS :=  $(or $(USERCXXFLAGS), )
USERASFLAGS  :=  $(or $(USERASFLAGS), )
USERLDFLAGS  :=  $(or $(USERLDFLAGS), )
USERLIBDIRS  :=  $(or $(USERLIBDIRS), )
USERLIBS     :=  $(or $(USERLIBS), )
DEFAULTLIBS  :=  $(or $(DEFAULTLIBS), )
STACKTRACE   :=  $(or $(STACKTRACE), )
USERBUILD    :=  $(or $(USERBUILD), )
EXTTOOL      :=  $(or $(EXTTOOL), )

ifneq (,$(wildcard ./.env))
  include .env
  export
endif

ifndef LIBBUTANOABS
  export LIBBUTANOABS := $(realpath $(LIBBUTANO))
endif

include $(LIBBUTANOABS)/butano.mak
