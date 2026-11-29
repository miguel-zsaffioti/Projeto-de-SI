-- Hotel fazenda é um tipo do inventário do OTO (RF08 e aba MH da planilha de tabulação).
-- No cálculo, entra só no GERAL, como na planilha (RevPAR por tipo: hotel, resort e pousada).
ALTER TYPE "tipo_hospedagem" ADD VALUE 'HOTEL_FAZENDA' AFTER 'HOTEL';
