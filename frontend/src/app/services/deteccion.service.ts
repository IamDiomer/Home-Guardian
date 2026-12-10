
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface RegistroAlerta {
  id: string;
  clase: 'smoke' | 'flame';
  fecha: string;
  confianza_maxima: number;
  url_evidencia: string;
}

@Injectable({
  providedIn: 'root'
})
export class DeteccionService {

  private readonly apiLocal = 'http://127.0.0.1:5000';

  private readonly tunel1 = 'https://7rhrqpxn-5000.brs.devtunnels.ms';

  private readonly tunel2 = 'https://kvlxg34h-5000.brs.devtunnels.ms';

  

  private apiUrl =
    ['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? this.apiLocal
      : window.location.hostname === '7rhrqpxn-4200.brs.devtunnels.ms'
        ? this.tunel1
        : this.tunel2;

  constructor(private http: HttpClient) {}

  detectarImagen(datos: FormData): Observable<any> {
    return this.http.post(
      `${this.apiUrl}/detectar`,
      datos
    );
  }

  detectarCamara(datos: FormData): Observable<any> {
    return this.http.post(
      `${this.apiUrl}/detectar_camara`,
      datos
    );
  }

  guardarDeteccion(datos: { imagen: string }): Observable<any> {
    return this.http.post(
      `${this.apiUrl}/guardar_deteccion`,
      datos
    );
  }

  comprobarEstado(): Observable<any> {
    return this.http.get(`${this.apiUrl}/api/estado`);
  }

  registrarAlerta(
    datos: Omit<RegistroAlerta, 'url_evidencia'> & { imagen?: string }
  ): Observable<RegistroAlerta> {
    return this.http.put<RegistroAlerta>(`${this.apiUrl}/api/alertas/${datos.id}`, datos);
  }

  historialAlertas(): Observable<RegistroAlerta[]> {
    return this.http.get<RegistroAlerta[]>(`${this.apiUrl}/api/alertas`);
  }

  eliminarAlerta(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/api/alertas/${id}`);
  }

  urlImagen(ruta: string): string {
    return `${this.apiUrl}${ruta}`;
  }
}
